# Changelog

All notable changes to Voyageur. Versions follow [Semantic Versioning](https://semver.org/):
before 1.0.0, new features raise the middle number and fixes raise the last one.

## [Unreleased]

## [0.12.10] - 2026-12-24

### Changed
- Dark mode has a new finish on every page: softly lit cards, glossy buttons, glowing rings and bars, and a lavender accent. Light mode is unchanged.

## [0.12.9] - 2026-12-24

### Changed
- More and Profile are now one page, **You**: your account, the health and training pages, settings, help and sign out. The tab and your picture both open it.

### Added
- The training plan fills in days without a run: a full rest day, strength, or easy elliptical, bike, rowing or swimming. Pick something else for any coming day.

### Changed
- The Plan page is much shorter: a countdown with your goal and forecast, today’s workout step by step, and this week as seven days you can tap. All weeks, race day, tune-up races and settings each open from one row.
- The Strength page leads with this week, then muscles, recent sessions and exercises. The plate calculator opens from its own row.
- **Demo preview:** adds sample strength sessions and a race.

### Removed
- The Map tab under Activity. Each workout still shows its own route.

### Fixed
- Faint text on the Plan page, and a stray “nullnull” under the hot-day paces.

## [0.12.8] - 2026-12-24

### Added
- Tap a friend’s workout to open it, with a larger map, stats, kudos and comments. Splits and elevation show only if your friend turns on the new “Splits and elevation” sharing switch, which starts off.
- Your own workout page matches: a larger map, stat tiles and a bar for each split.

### Changed
- Activity, Calendar, Friends, Journal, Journey, Body, Nutrition and Plan pages redesigned. Activity shows each route on a street map, with distance, pace or speed, and time.
- Progress has a new layout. Fitness leads with training load and the Cardio and Muscular gauges, then small tiles that open the full cards. Records shows personal bests as tiles and best efforts and routes as short lists, with strength records under Strength. Trends has one chart with a Distance, Sessions and Time switch and paired bars against last year.
- Home has a new layout. On a phone, swipe between Scores and your activity rings. Goals sit first under Today, fold into one line and open in place. Training balance replaces the Load vs recovery chart (tap it for the chart). Fueling, Latest run, Weekly volume, Energy and Stress have cleaner tiles.
- The accent colour is now blue, and each goal has its own colour.
- **Home is now a grid of tiles:** a short headline, then Today (scores, rings, health monitor), Training (load against recovery, weekly volume, latest run) and Goals and habits. The side panels are gone.
- **The other pages follow it:** key figures are bigger and sit on colour tiles, side panels are gone, and Journey flows in columns.
- **No more colour themes:** Appearance now offers Auto, Light or Dark only. Everyone gets the same colours.
- **No repeats on Home:** one Scores tile holds the four rings, the 14-day recovery history, energy and stress. It replaces the separate Readiness, Coach and Food today tiles, and Log today sits under the headline.
- **A calmer Home:** colour is kept for Scores and Load vs recovery, bar charts share one style, and Journey, Get started, your year in review and On this day sit together under More for you.
- **A modern, neutral look:** near-black or light grey pages with plain cards, one lime accent, colour saved for the lead tiles, a large plain readiness number in place of the dot digits, drawn ticks in place of emoji, explanations behind a tap, a slim top bar, a frosted tab bar, and a slim icon rail on big screens.
- **Rings are drawn like Apple's:** a gradient that brightens toward a round end, which shades whatever is just ahead of it, including the lap below once you pass 100%. Score gauges, goal rings, the Journey level and the macro rings are drawn the same way.
- **Better on phones:** small tiles sit two up, Readiness is shorter, activity filters wrap instead of running off the screen, and there is room above the bottom bar.
- **Demo preview:** `npm run preview` also signs in with `demo` / `demo`, and fills every screen with sample data. This only exists in the preview.

## [0.12.7] - 2026-12-17

### Changed
- **A new look:** a warm cream page, a deep-plum "Today" card with a serif headline, teal for links and active tabs, and lime for the main buttons. Headlines are set in Newsreader, text in Schibsted Grotesk and small labels in Space Mono. Dark mode is plum too. Cards have a thin outline and a soft shadow, and the top bar blurs what scrolls under it.
- **A new layout to match:** Today now opens with the plum card, then numbered sections ("2026 so far", "Your goals") with a deep-plum Trends card, a teal Journey card and soft pastel goal chips. Everyday cards are frosted glass over a soft pastel wash. Every page gets a small area label (Activity, Progress, Health…) above its serif title, and today's recovery shows as an italic line under the Today title. The sidebar is a floating frosted panel with the current page as a dark pill, and the phone tab bar is a frosted pill to match.
- **The fonts come from your own server:** they are bundled (about 110 KB, SIL Open Font License) so the page still loads nothing from other sites. If a font is missing, the page falls back to your device's fonts.
- **Colour choices:** the default colour is now "Voyageur" (teal) instead of green, and the old "Teal" is now "Lagoon", a bluer teal. Your saved choice is kept. Every colour pair, for all 16 choices in light and dark, is checked for readable contrast (`node scripts/contrast.js`).

## [0.12.6] - 2026-12-17

### Added
- **WHOOP:** connect your WHOOP account in Connections. Workouts (with heart rate, distance, climb and calories), sleep time, resting heart rate and HRV come in, counted once with the same workout from Garmin or Apple Health. Like Oura and Polar, you make your own app at developer.whoop.com and paste its client ID and secret. WHOOP's recovery and strain scores are not copied: Voyageur works those out itself from the data.
- **New data in minutes, not hours (WHOOP):** each person's WHOOP card shows a webhook address. Paste it into your WHOOP app and Voyageur fetches new data when WHOOP says it is there. The signature is checked with your own app secret, nothing in the message is stored, and the regular sync stays as the fallback.
- **New data in minutes for Oura and Polar too:** after you connect, Voyageur registers its own webhook with Oura (and renews it daily, since Oura's run out) and with Polar (one per app; its signing key is kept sealed). Oura messages are checked with your app secret, Polar's with its signing key, and as with WHOOP nothing in a message is stored: it only makes Voyageur fetch again. Needs an https address; without one the regular sync is used.
- **Withings:** connect a Withings scale or watch to bring in weight and VO2 max (one reading a day, the last one). Same own-app sign-in as the other services. Steps, sleep and workouts are not read yet: Withings' own documentation did not describe those answers well enough to build on, and its notifications are unsigned, so it syncs every few hours without a webhook.
- **Admins can switch a service off:** a switch on each service's card. Off, nobody can connect it and it stops syncing; sign-ins and data stay, and people who never connected it no longer see it.
- **How much each source brought in:** Garmin's card and every connected service's card say how many workouts and daily values it has delivered and from which date to which.

## [0.12.5] - 2026-12-17

### Fixed
- **Today no longer jumps while it loads:** the Journey card and the weather line used to appear only after their answers arrived, and the Journey card disappeared and came back each time Today redrew, pushing everything down a few times and moving buttons under your thumb. Both now keep their space from the start, and the Journey card redraws at once from its last answer.

## [0.12.4] - 2026-12-17

### Changed
- **Energy Bank now works like a bank:** it starts the day at your charge (60% Recovery, 40% Sleep) and the day spends it: 5 points for each point of Strain and a fifth of your Stress score. Before, it was an average of the same four scores, which kept it in the 60s and 70s on almost every day. Now it is high after a good night, falls as you train, and can drop to the 20s or 30s after a hard, stressful day. Past days are recalculated with the new formula, using that day's full strain.

### Fixed
- **"Leave without saving?" no longer appears after you saved:** when the Save button sat in its own row or wrapper, pressing it did not clear the edits of the larger part of the page it belonged to, so leaving afterwards still asked. Saving now clears every edited part that holds the button. A form that fails its checks (a required field left empty) is not treated as saved, so it still asks.

### Fixed
- **Releases are automatic again:** merging a version bump to main now tests it and publishes the GitHub release. Since signed tags became a manual step, no release was made after 0.10.11, so `vy update` kept installing 0.10.11. Signed tags still work; set the repository variable `AUTO_RELEASE` to `false` to sign them yourself.

## [0.12.3] - 2026-12-17

### Added
- **Coach line on Today:** one plain sentence at the top of the readiness lines, built from your Recovery, readiness for a hard day, strain target, ready clock, sleep and Journal ("Good day for a hard session: aim for strain 7 to 10", "Take it easy today"). Rules only, nothing sent anywhere. It shows for today only, and says to rest if you logged feeling ill.
- **Habits and your next run:** on the Trends page, the day-after pace and efficiency for runs after a logged Journal habit against runs after a day without it. Needs 4 runs of each, runs of 3 to 16 km with a heart rate. A pattern, not a cause.

### Changed
- **Strain is now scaled to you:** the curve is set by your usual busy day over the last 6 weeks, so a typical training day is about 5 for everyone. Before, it was fixed at about an hour of steady running. With fewer than 3 busy days to learn from it works as before. The day itself is left out of the baseline, so a score does not move once the day has passed, but past strain, Energy and strain history will look different from before if your usual day is not an hour.

## [0.12.2] - 2026-12-12

### Changed
- **Activity list:** shows one month at a time instead of the whole year in one long scroll. Previous and next buttons above the list and at its end move a month back or forward, skip months with no workouts and carry on into the year before or after. The year chip opens that year's latest month with workouts. Weeks, their totals and the route drawings stay as they were. Search still looks through every year in one list.
- **Goals card:** when you have met your weekly workout goal, the line reads "13 workouts this week, goal of 1 met" instead of "13 of 1 this week". The Today chip says the same in short.

- **Undoing an Apple Health import:** it now takes back the import's daily readings, such as steps and sleep, as well as its workouts. Each reading goes back to what it was before the import, and a reading that came in after the import stays. An import that brought only daily readings can now be undone too. Imports made before this version can still be undone, but only their workouts.

### Fixed
- **Goals card:** the Weekly workouts row no longer sits indented from the other goals.

### Security
- **Challenges:** someone who joined a challenge shows by name only to their friends. Everyone else sees "Another member" with that person's total.
- **About page:** an admin's name is shown only when that admin ticks "Show my name under Who runs it". Admins who sign in with a password are now included when they do.
- **Privacy wording:** the About page now says that steps are shared only as a challenge total, how the hidden route zone works and that you choose its size, what a shared workout page shows, and that maps come from OpenStreetMap and weather from Open-Meteo.
- **GitHub Actions:** the test and release workflows use actions/checkout and actions/setup-node pinned to fixed commits instead of a tag that can move.

## [0.12.1] - 2026-12-12

### Fixed
- **Ski distance:** a day at a ski resort recorded by both Garmin and Apple now shows the distance of your runs, as Apple Health does, instead of Garmin's total, which counts the lift rides too. Ski days already stored are put right when the server starts. A ski day from Garmin alone still uses Garmin's figure.

### Changed
- **Activity list:** each workout with a route shows a small drawing of it again in place of the sport icon.
- **Goals card:** a long goal line, such as a yearly distance with its pace and days left, now wraps under the goal's name instead of running off the card. Every goal's edit button sits at the right edge, level with its name. Distance targets have a thousands comma, as in "1,093.3 of 1,250 mi".
- **Numbers across the app:** distances over 1,000 have a thousands comma everywhere, including week and year totals, shoes and friends' totals. Rain in a workout's weather shows in inches when you use miles. Climbing badges give feet as well as metres, and distance badges have commas.
- **Friends feed on a phone:** a card's stats sit two to a row on a narrow screen, so a pace like "10:45 /mi" no longer runs into the next stat.
- **Calendar:** each day shows its workout time as "2h 48m" or "59 min" instead of "168m", which could be read as meters.

## [0.12.0] - 2026-12-11

### Changed
- **Tab bar:** it is now fixed at Today, Activity, Progress, Friends and More, and each tab always opens its first page. Activity, Progress and Friends share one row of views at the top. More lists everything else in four groups (Health, Training, Account, This server). Choosing your own tabs is gone.
- **Activity:** one list grouped by week, each week with its totals, that keeps loading as you scroll. Search, sport, year and source sit at the top, with tags and saved filters under More filters. Calendar and a new Map of the year's routes are views of their own. Compare now starts from the workout page. Friends' workouts moved to the Friends tab.
- **Progress:** Fitness holds your goals, which you can now edit in place, then training load, fitness and fatigue, heart rate zones and the race predictor. Records shows personal bests with each year's best, best efforts, strength records and achievements.
- **Connections:** one page with a row per source, its status and a re-sync button. Each source's setup guide, re-sync and disconnect open inside its row. Data health, imports and API tokens follow. The old Sync page and the Connections section of Profile lead here.
- **Friends:** the feed of friends' workouts is the Friends page, with kudos and comments on each card. Finding people, requests and invites are behind the Add button.
- **Today:** the page is called Today, goal chips say "12 days" instead of "12 d", and their links lead to your goals.

### Fixed
**Sync and your data**
- A Garmin sync that fails no longer moves the sync point forward, so a few failed days are fetched once Garmin works again. What a failed sync already fetched is kept. Strava, Oura and Google Health work the same way.
- Once a day a sync looks back 30 days, so workouts your watch uploads late (after a trip) still arrive.
- A refusal on one daily type, like HRV, is skipped with a warning instead of marking your Garmin key as rejected. One route or set file that Garmin refuses no longer blocks all the others.
- Apple Health sleep is kept as one night, filed under the day you woke, instead of being split at midnight.
- A very short recording (under a quarter of the other's length) is no longer merged into a full workout from another source, so a 90-second Garmin start can't replace a 40-minute Apple run.
- A full re-sync hides workouts you deleted in Garmin Connect. Two Garmin devices recording the same session (watch and bike computer) are merged like any other duplicate.
- Strength sets from Garmin get the exercise's full name, like "Barbell biceps curl", instead of "Curl". Renaming only remembers names you type, and sets are read again for 48 hours so fixes made in Garmin Connect come over.
- Push-ups, pull-ups, chin-ups, sit-ups, step-ups, flyes, hip raises and similar now count toward muscle load.
- Health Auto Export active calories are kept, Apple times without a time zone are refused instead of being read as UTC, and weight sent in pounds is converted.
- Exporting and then importing keeps hand-entered and file-imported workouts and the private mark. Photos are skipped on import instead of making large exports too big.
- `vy restore` of the oldest backup no longer deletes that backup, and the service restarts if a restore fails.
- Deleting a workout removes its share link, so an old link can't show a newer workout.
- Deleting an account or disconnecting Garmin during a sync no longer crashes the server or brings the data back. A stray error is logged instead of stopping the server.

**Numbers**
- Goals, the Journey week, rings and load cards use your own date, so they no longer roll over to tomorrow after 6 pm in the Americas.
- The race plan stays on race day, and edits keep working after a moved workout's day has passed.
- Removed workouts no longer count in Journal habits or scores, and max heart rate ignores removed workouts and single sensor spikes.
- Nutrition's burned estimate uses your all-day active calories. Race predictions ignore impossible runs. Trail runs go to trail shoes.
- "Your usual week" counts only weeks since your first workout. Search filters before it limits results, and "mar" also finds "Marathon".
- One sleep goal of 7.5 hours is used everywhere when you haven't set one. Day streaks look back past last year. "Ready for a hard day in about N h" counts down.

**Screens**
- Times no longer show as "7h 60m". Words like "1 sets" and "1 days" read correctly.
- Charts have round numbers on the side, and readings on one day no longer draw a lone line.
- Back from a workout returns to where you were in the list. Refresh works on a workout page. The phone's back button closes a pop-up.
- The Journal warns before you leave with unsaved + or − taps, and the privacy switch on a workout no longer gives a false unsaved warning.
- Initials and other text on the accent colour are readable in dark mode and with every accent.
- "Invite a friend" opens the invite card. Year in review shows in Profile only when it's available, and past years can be replayed. Trends shows the current year.
- Back no longer bounces on Calendar, unknown addresses show "Page not found", and Records lights the Profile tab. Goals' days left agree.
- The app works offline from a cold start, and each build gets its own offline cache.

**Server**
- The monthly recap waits until the month is over in the Americas. Daily backups no longer drift an hour later each day. The phone calendar keeps today's planned workout in the evening.
- Downloaded GPX files leave out points with no GPS. Too-large uploads get a clear message, and big imports have more time.
- Duel invites near the start of a month notify. The demo data script finishes.

## [0.11.0] - 2026-12-11

### Security
- The server only believes the visitor address in X-Forwarded-For when the request comes from a proxy listed in the new TRUSTED_PROXIES setting. New installs listen on 127.0.0.1 behind a local proxy. The older TRUST_PROXY=1 still works but now trusts private network addresses only, and the server warns about it at start.
- `vy update` installs the latest release instead of the newest commit on main. After `vy set-signer`, it installs only releases whose tag is signed with that key, and stops otherwise. Releases are now published by pushing a signed version tag.
- Making a read key, unlinking Authentik and deleting your account ask for your password again. Changing your password, or signing out your other devices, also removes read keys and the widget and calendar addresses. Sessions end after 48 hours without use (SESSION_IDLE_HOURS).
- Shared routes and friends' routes hide a fixed zone near where you usually start and finish, placed so its middle is not your door, instead of a 200 m circle centred on the start. Each person picks its size under Friends: small (about 300 to 450 m), medium (600 to 900 m, the default) or large (1.2 to 1.8 km).
- At most four password checks run at once, with a short queue; the rest get "server busy". Imports are limited to five an hour per person, and the service has a memory cap.
- When email is set up, someone joining from a copied invite link confirms their email address with a code first.
- Only the first sign-in on a new server becomes admin. A device that gets one account's reminders cannot be moved to another account by someone who only knows its address. Password reset answers take the same time whether or not the account exists.

### Changed
- The Strength page is shorter. It opens on This week (sessions, sets and which muscles are still recovering), your last three sessions and a list of exercises. Logging a session and the plate calculator open from buttons, all muscles and older sessions from links, and exercises not done in three months from a button.
- Each exercise has its own page: heaviest set and estimated 1-rep max with the day each was set, what you did last time, a chart of the heaviest set each day, and every day you did it. Rename and Combine with are there too.
- Sessions list each exercise once, like "4 sets · 8–12 reps · 25–40 lb", instead of a line per set.

### Fixed
- The Activity tab no longer opens on Strength after you visited Strength from a workout or a record.
- Strength charts have round numbers on the side and draw one point per day, so a single day no longer shows as a straight up-and-down line.
- Lines your watch saved without an exercise name are no longer mixed into one "Unnamed exercise" with a best no single exercise reached. The page says how many there are.
- When your watch recorded two names as the same exercise, the page offers to combine them. Renaming now also catches names that differ only in capitals or spaces.

## [0.10.11] - 2026-12-09

### Changed
- The Nutrition card on Today stays all day and says "No food logged yet today" until food arrives, instead of disappearing.

## [0.10.10] - 2026-12-09

### Changed
- Tidier spacing under the Activities list and between the dials and Goals on Progress. Add an activity ends with an Add button again.
- The Activities page is just the title, the Explore row, search and your workouts. The week strip and the Cardio and Muscular dials are gone from it; the dials now sit at the top of Progress. The Add button is a round plus.
- Add an activity is tidier: type, name, date and time, duration and distance up front, the rest under More details. It has a Cancel button and a round plus to add.
- Your workouts show five to a page with Prev and Next (or swipe). The calendar is a fold-away section under the list instead of its own page.
- Records moved to your Profile menu.
- Removed the Heatmap and Segments pages (the Explore row now lists Progress and Strength).
- When one source holds two recordings of the same workout, its buttons say which is which (the app or device that wrote it, and the start time) instead of both reading Apple Health.

## [0.10.9] - 2026-12-09

### Changed
- Activities is less crowded. Your workouts are compact cards with a small route drawing, two key numbers and your effort, and the whole card opens the workout (rows in the compact table do too). The seven tabs are now one Explore row of Calendar, Progress, Records, Heatmap, Segments and Strength, and those pages show a way back instead of the tabs. The Detailed and Compact switch moved under Filters.
- The month popup on the week strip is gone. It never filtered the list; tapping a day opens that day.

### Added
- An Effort slider (1 to 10) in How did it feel?, between the feel buttons and the note. It saves with the same Save button and stays Not set until you move it.

### Fixed
- Health's minute-by-minute "Exercise Time" totals were being stored as workouts, each with a made-up one-mile distance. They piled onto real activities as dozens of extra "Apple Health" source buttons and gave strength workouts a distance. They are now ignored when they arrive, and the ones already stored are cleared when the server starts.
- Strength and yoga workouts never show a distance unless you set one yourself.

## [0.10.8] - 2026-12-08

### Changed
- The Cardio and Muscular cards on Activities now show a training load number with a status from the names training watches use (Detraining, Recovery, Maintaining, Productive, Strained, Overreaching). The dial has a green arc for your usual range. Cardio load is your workout minutes weighted by heart-rate intensity over 7 days. Muscular load is the reps you lifted. Your usual week is the average of the 4 weeks before, and the usual range is 80% to 130% of it.

### Added
- If Garmin sends a perceived-effort rating for a workout, it fills the workout's Effort (1 to 10) when you haven't set one yourself. Your own rating is never replaced.
- After a Garmin sync, the sync log notes which fields on your newest activity look like an effort rating (for example perceived exertion or how it felt), so we can tell whether Garmin sends them. Only the field names and their values are listed, nothing else.

### Fixed
- Today's four gauges, the Energy Bank bar, the nutrition card and the health monitor lost their styling in an earlier edit and showed up unstyled. Restored.
- Words no longer break in the middle on a phone (for example Resting and Activity in the Body age table). Table cells and stat values only wrap between words.

## [0.10.7] - 2026-12-08

### Added
- Optional calorie, protein, carb and fat goals in Profile → Goals. Without them, targets are estimated from your weight and what you burn.

### Changed
- Nutrition is redesigned: a calorie dial, protein, carbs and fat goals with grams left, dot grids you can switch between grams and percent, a net energy bar, day-by-day navigation, and trend cards that open the full charts.
- The Cardio and Muscular cards on Activities are gauges: the needle is this week and the green arc is your usual range. Tap one for the explanation.
- Today has four gauges across: Recovery, Strain, Sleep and a new Ready score for a hard day. Ready starts from Recovery, loses up to 20 points after two hard days and gains 5 after two easy ones.
- Energy Bank is now a segmented bar under the gauges instead of a tile.
- The year in review now appears from December 15 to the end of the year and goes away on New Year's Day. The banner on Today can be dismissed, and Year in review stays in the More menu and side menu for that whole window.
- Profile → Goals can work out your calorie, protein, carb and fat goals from your height, weight, activity and what you want to do (lose weight, lose fat and keep muscle, maintain, or build muscle). The numbers follow Mayo Clinic guidance: about 500 calories a day less to lose weight, and 1.2 to 1.5 g of protein per kg for people who exercise.
- The separate Readiness card on Today is gone. It was the Recovery score shown twice, and tapping Recovery still shows the same breakdown.
- Today has a Nutrition card (calories against your target, protein, carbs and fat) and a Health monitor (resting heart rate, HRV and sleep against your own usual range). Each opens its page.
- Journey is no longer listed in More or the side menu. Open it from the Journey card on Today.
- Trends is no longer listed in More or the side menu, since the Trends card on Today opens it. You can still pin it to the tab bar.
- The This week card moved off Today into Trends. Trends now has an Against a year ago card for the week, month and year, and the week view also shows your usual week.
- Health is split up: Journal, Body and Nutrition are each their own page, with no tab strip. They live under More and you can pin any of them. The default tab bar is Today, Activity, Friends and Plan, and a saved Health tab is dropped.
- Health no longer has a separate Day screen. Tap a day anywhere and you get the Today view for that date.
- Journal and past days show an Automatic section (steps, cardio, strength, zone 2, sleep, calm, food, protein) worked out from synced data. Tap a row to see the numbers, or override it by hand.
- Close your rings now sits inside the Today card, under Recovery, Strain and Sleep, with the effort and readiness lines below it, so there is one card for how today is going.
- Color themes are retuned one by one with deeper, calmer backgrounds, brighter accents and a richer year in review banner. Sky keeps its look. Silver is lighter and cooler with a faint metal sheen.
- Profile Preferences, the data priority choice and Emails each have one Save changes button at the bottom instead of a Save beside each setting.
- If you have edited a form and not saved it, leaving the page (a tab, a link, Back, or closing the app) asks whether to save, keep editing or discard. This covers every form with a Save button.
- Pick how the rings look on Today in Profile → Preferences: classic, big ring with percentages, progress bars, or a compact ring with a week streak.
- Looking at a past day now shows the same Today card, with Recovery, Strain, Sleep and rings for that day.
- Tap any stat on Trends (Sessions, Distance, Time, Climbing, Active days) or the sports bar for a bigger view with how it compares, its best stretch and a by-sport breakdown. The This week card on Summary opens a day-by-day view.
- Tap a Body card on Trends for a larger view with its own Year / Month / Week switch, starting on the time frame you picked on Trends. A More menu there has the other ranges (last 7 days, last month, last 12 months, all time) and a custom range.
- The Body section on Trends follows the Year / Month / Week you pick. The per-card 1M / 3M / 6M / All buttons are gone, and an odd last card spans the full width.
- The time frame on Trends is a Year / Month / Week switch, and the year drop-down is gone.
- The demo data for `npm run preview` now has step, sleep, workout, distance and weight goals, so the goal chips aren't empty.
- Summary now starts with the goal chips, then the Journey card, then Year in review.
- What's new no longer sits on Summary. It shows up in Notifications as one item; tap it to read the changes in a pop-up. You can turn it off in Profile under Preferences.
- `npm run preview` restarts itself when the server code changes and keeps you signed in across restarts.
- Goals are now small chips in a row at the top of Summary. Tap one for its streak, last 7 days, Freeze today and See every day.
- The More tab now opens as a pop-up card above the tab bar instead of a new page. "Customize your tab bar" is a link inside it.
- The Journey card is smaller and sits right under the chips.
- New Trends page. It's the same layout for Year, Month and Week: one big number and chart (tap Distance, Sessions or Time to switch it), a bar of where it came from, and All stats, Sports, Highlights and Body folded below. It lives under More (or pin it to the tab bar), and Summary gets a small Trends card.

## [0.10.6] - 2026-12-08

### Fixed
- The seven days under the rings now show each day's actual rings, and tapping one opens that day.
- On a past day, the rings card now opens the month view too, so you can tap another day without going back to Today.

### Changed
- The date at the top of Summary is now plain text. Pick any day from the rings calendar (tap the rings card). On another day, the rings card shows a Go to Today button in place of Customize.
- **One Active calories ring.** It replaces the separate "Workout calories" and all-day "Active calories" options. It uses your all-day active energy when Garmin, Oura or Apple Health sends it, and otherwise the calories from your workouts (never both added together, since the all-day figure already includes workouts). A ring you had set to Workout calories becomes Active calories.

## [0.10.5] - 2026-12-08

### Added
- **Customizable rings.** Each of the three rings can be any of 27 things, in four groups. Activity: Move, Strain, Steps, Active calories (all day), Distance, Workout calories, Workouts, Active day, Longest workout, Variety, Climb, Strength and Hard minutes. Body: Sleep, Sleep score, Recovery, Calm (stress at or under a goal) and Weigh-in. Food: Protein and Food log. Habits: Water, Meditation, Rest, Journal, Caffeine cutoff, Alcohol-free and Screens off. Each ring can have its own goal, and Reset brings back Move, Strain and Steps.
- **Month view for your rings.** Tap the rings card to see a month of rings, tap a day to open that day on Summary, and use Edit rings & goals in the same pop-up to change what each ring counts.
- **Active calories for the whole day.** A new daily number from Garmin's daily summary, Oura, and Apple Health (send daily active energy from a Shortcut as `active_kcal`).

## [0.10.4] - 2026-12-08

### Fixed
- **Picking a day at the top of Summary now shows that day.** The date in the header changes and the page shows that day's rings, scores, body readings, workouts and journal, with ‹ › to move between days and "Today" to come back. Rings also show on the Day page.

## [0.10.3] - 2026-12-08

### Fixed
- The day picker at the top of Summary now opens a visible date pop-up, so "Pick a date…" works on iPhone.

## [0.10.2] - 2026-12-08

### Changed
- **Badges are paged.** Five at a time, with Prev/Next buttons and a swipe on phones, so the list no longer fills the screen.
- **Levels are lower and much harder to climb.** Each level takes noticeably longer than the last, so a big total lands around level 10 instead of the fifties. Frames and titles unlock at the new levels.

### Added
- **XP for closing rings.** One ring earns 10 XP, two 25 and all three 50. All three on days in a row adds 10% for each day, up to double, and every extra lap past 100% on a ring adds 5 XP (up to three laps per ring).
- **Close your rings.** Three rings on Today: Move (workout minutes, 30 by default), Strain (reach the effort that suits today's Recovery) and Steps (your step goal). Rings keep going past 100% with extra laps, and the last seven days sit underneath. With the last seven days underneath. Set the Move goal under Progress → goals.
- Team challenges (everyone pools toward one goal) and one-week duels against a friend.
- **Color themes retint the whole app.** Picking a color now changes the background, cards, lines and text, in light and dark, and the status bar at the top of the screen. Black is a true black theme.
- **Comeback bonus.** The first workout after a week away earns double XP.
- **Weekly streak with freezes.** Hit your weekly goal to build a streak. Every fourth week in a row earns a freeze (hold up to two), and a freeze covers a missed week on its own. Rest, illness and injury weeks never break it.
- **Virtual journeys.** Pick the Camino de Santiago, John Muir Trail, Tour du Mont Blanc or Appalachian Trail and your miles carry you along it, with a postcard at each stop.
- **Rewards.** Levels unlock a title and six frames for your picture. Badges, postcards and your level make a card you can share.
- **Over 500 badges.** Badges now come in families that climb through tiers (Bronze up to Mythic) for volume, distance, time, climbing, effort, running, riding, swimming, hiking, strength, consistency, habits and a few just for fun. There are **week, month and year badges** that start fresh each period and can be earned again, and **lifetime badges** earned once. Filter by kind and category on the Journey page.
- **Recovery time for each workout.** A workout page now says how long that session needs, like "About 16 h, ready by Fri 11 PM". Sleep, naps and stretching, meditation, sauna, cold plunge or massage in the Journal shorten it (by up to a third), and feeling ill, sore or injured lengthens it.
- **Ready for a hard day.** Overview shows when you will be recovered from your last few workouts.
- **Strain target.** Overview shows the effort that suits today's Recovery, and how much is left to reach it. Tap it for how it is worked out.
- **Your biggest week** is its own slide in Year in review, with a bar for each day.

### Fixed
- Year in review: every slide now shows what it is about. The running and cycling cards show the biggest running and riding week instead of one week across all sports, the biggest week by time moved to the biggest month slide, and the milestones slide says it counts all sports.
- Possible duplicates shows the real number instead of stopping at 10, and only offers two workouts that started within 20 minutes of each other and overlap.

## [0.10.1] - 2026-12-08

### Added
- **Cardio and Muscular on Activities.** Two cards compare this week with your usual week (the average of the four before it) and show your usual range with a word for it: Detraining, Easing off, Maintaining, Building or Overreaching. Tap one for what it means and how to improve it.
- **Tap a goal card to learn about it.** Steps, Sleep and Weight open an explainer with a Mayo Clinic link. Tap the month name on Activities for the whole month; the page also has a Guides page (Profile, Guides) for getting started and each service.
- **Profile is a menu.** Profile opens as grouped lists (General, Data, Resources) and each row opens one page: Account, Appearance (light or dark, color theme, app icon), Preferences, Goals and shoes, Connections, Data and export. There is a new What's new page with recent releases.
- **The week on Activities, and a day menu on Today.** Activities opens with the week and a dot on every day you trained; tap a day to open it, or the month name for the calendar. The date on Today is a menu: pick an earlier day, or any date, to open it.
- **Learn more on score popups.** Sleep, Stress, Recovery and Strain link to a Mayo Clinic page on the same topic. Scores that are Voyageur's own calculation say so.
- **A bigger Journal, in groups.** The Journal shows the week with a dot on every day you logged, and its habits sit in Daytime, How your body feels, Recovery, Evening and Life. New: nicotine, added sugar, a long fast, feeling ill, muscle soreness, injury or pain, headache, poor appetite, heavy legs, a nap, sauna, cold plunge, massage, a sleep aid, a hot or noisy room, a long day on your feet and supplements. Being ill, nicotine, high soreness and a bad sleep room nudge your scores; the others only feed "What your nights say".
- **Color themes.** Pick an accent color in Profile, Preferences: Green (the default), Coral, Terracotta, Amber, Gold, Mint, Teal, Sky, Blue, Indigo, Violet, Pink, Rose, Silver, Grey or Black. It is saved to your account, so it follows you to every device, and score colors for good, fair and low do not change.
- **Your picture in the top bar.** It opens Profile from every page. On phones the tab bar now floats as a pill.
- **The Journal ticks what it can see.** Stretching or mobility comes ticked when you logged yoga or stretching that day, Morning daylight when you had an outdoor workout before 10 am, and Stressful day when the watch's all-day stress averaged 51 or more. Caffeine after 2 pm ticks by itself when you add a cup after 2 pm. Each tick shows why, and unticking one keeps it off. The "What your nights say" table counts these too. Water, alcohol, late meals, screens and travel still need you, because Voyageur has no record of them.
- **Your Journal now nudges your scores.** Habits logged on a day count toward the next morning's Recovery and Sleep (alcohol, caffeine after 2 pm, a late meal, screens before bed, stress, travel, and on the plus side daylight, stretching, meditation and water), and a stressful day or travel adds a little to that day's Strain. Energy follows from those. Each score shows the nudge on its own "Journal" line, capped at 6 points for Recovery, 10 for Sleep and 1 for Strain, and the 90 day charts ring the days after a logged habit. These are fixed rules of thumb, not measurements of you. A switch on the Journal page turns it off.
- **Health pages use the full page width.**
- **Connect Strava, Google Health (Fitbit), Oura and Polar, with guides for COROS, Suunto and other apps.** Strava, Oura and Polar use each person's own app: you paste your own client ID and secret in Profile → Connections, they are stored encrypted for you alone, and nobody else can use, see or change them. Google Health uses one app the admin adds for everyone. Then each person signs in to their own account with OAuth. Workouts and daily readings (sleep, steps, resting heart rate, HRV, weight, VO₂ max where the service has them) sync every few hours, with Sync now and Re-sync everything on the Sync page. A workout also recorded by Garmin or Apple Health is counted once. Creating a Strava app needs a Strava subscription. Strava is also the way in for COROS, Suunto, Wahoo and Zwift. Polar reads workouts from the last 30 days that Polar keeps available. COROS and Suunto do not offer personal API access, so Connections has How to cards for them (and for other apps) that explain the Apple Health and file routes. Client secrets and tokens are stored encrypted. Google Health and Oura were built from their documentation and have not been tried against a live account. See docs/CONNECTIONS.md.
- **Connection setup moved to Profile → Connections; Sync now just shows status.** Garmin, the Apple Health history import, activity files, the Shortcuts, Health Auto Export and API tokens live under Profile → Connections. The Sync page shows when each source last synced, with Sync now and Re-sync everything for Garmin, plus data health, possible duplicates (now a compact list) and recent syncs.
- **Your username lives on the Profile page.** The Friends section is gone from Profile. Once you have a username, Friends → Find people shows your friend link and QR code with it already filled in, instead of asking for it again. The empty Friends page and the Get started checklist point to Profile for choosing one.
- **`npm run preview` tries Voyageur on your own computer** with made-up demo data and a sign-in-free login, so you can look at changes before merging. Open `/auth/login?as=member` to see what a plain member sees, or `/auth/login?as=admin` to switch back.
- **A ready-made Apple Health Shortcut, with step-by-step instructions.** The Sync page now links to a built-in Shortcut and walks through setting it up: add it, type your server address and token into its last action once, run it, then schedule it. After that it runs with no questions. Admins can still point it at their own copy. The page also links ready-made Shortcuts for blood pressure readings and for calories and macros. For anyone who would rather build their own, "Or build the Shortcut yourself" has seven short steps with Copy buttons and fixes for common errors.
- **Forgot password.** The sign-in page has a "Forgot your password?" link that emails a link good for 15 minutes and for one use. The answer is the same whether or not the address has an account, and choosing a new password signs every device out. Needs email set up (Admin, Email); accounts that use Authentik reset there.
- **Get started checklist.** New people see a short card on Today: choose a username, bring in workouts, add a birthday or maximum heart rate, add a friend, and (on phones) add the app to the home screen. It ticks itself off and can be hidden.
- **About this server.** A page for everyone signed in: who runs the server, a contact the admin sets (with a "Report a problem" email button), what friends can and cannot see, and how data is handled, including that the host can technically see what is stored. Admins edit the contact and a note on the page itself.
- **What's new.** After an update, Today shows what changed since you last looked, once, with a Got it button. New accounts start up to date.
- **Journey.** A new tab with levels, badges, weekly quests and a friends league, plus a small Journey card on Today.
  - **XP** comes from your heart rate zones (harder minutes earn more). Workouts without enough heart rate use minutes times how hard that kind of workout usually is, or your own 1 to 10 effort rating. Very long sessions are capped at four hours.
  - **Levels** start easy and take longer each time.
  - **Badges** (17): first workouts, 5K, 10K, half and full marathon, century ride, climbing, early bird, big week, seven days in a row, 100-mile month, variety, four seasons and a comeback after two weeks away. Each shows the day you earned it, or how far along you are.
  - **Weekly quests:** three goals set from what you have been doing lately (or from your training plan), worth 75 XP each. Rest days never count against you.
  - **Friends league:** this week's XP among you and friends who share it. Workouts you keep from friends are left out, and Journey can be hidden under Preferences or by friends from "What your friends can see".

### Fixed
- The Activities filters are tidier: search and one Filters button, with sport, source, tag, year and saved filters folded underneath.
- The "year in review" banner follows your color theme, and the Journal sits in two columns on wide screens.
- On phones the floating tab bar sits on a solid band, so the page no longer shows through around it.

## [0.10.0] - 2026-12-08

### Added
- **QR codes for friends.** Your username shows as a QR code under Friends → Add a friend or invite. A friend scans it with their phone camera (it opens your address and asks to send a request) or taps "Scan a QR code" in the app, where the browser supports it. Scanning asks before sending anything. The camera is only used after that tap, and the code is made on your device with no extra libraries.
- **Usernames.** Signing up from an invitation now asks for a username (suggested from your name). It is unique on the server regardless of capital letters, 3 to 30 letters, numbers or dashes, and a few look-alike names such as admin are reserved. Change it any time under Friends in Profile; a taken name is refused. Friend requests and friend lists show @username.
- **Add a friend by username or email.** Type an exact username or email address to send a request. The reply is the same whether or not someone matches, and names are never searched, so nobody can browse the member list.

## [0.9.3] - 2026-12-08

### Fixed
- **Tight gaps.** The time-frame dropdown on Summary no longer sits against the banner below it, and the date-range chips and controls on history pages have room before the cards under them.

## [0.9.2] - 2026-12-08

### Added
- **Weather heads-up on the Plan.** With weather turned on in Profile, runs planned in the next 7 days show a note for rain, thunderstorms, heat, deep cold or strong wind, using the forecast near where you last recorded a route.
- **Share one workout.** A secret read-only link for a single workout shows the name, distance, time and a route that stops short of your start and finish. No heart rate, notes or photos; turn it off any time. (Training plan calendar subscriptions already existed.)
- **Keep a workout from friends.** A switch on the activity page removes one workout from friends' feeds, lists, photos and totals. You still see it and it still counts for you.
- **Parts on gear.** Add a chain, cassette or insoles to a bike or pair of shoes with its own replace-after distance; it counts from the day you fitted it, with a "Replaced today" reset.
- **Data health on the Sync page.** Each source with what it sent in the last 14 days and when it last arrived, plus warnings when a source or a reading (sleep, steps, weight...) has gone quiet, and notes about workouts filed under Other, test recordings of two minutes or less, and workouts found in more than one source.

- **Undo an import.** File imports and Apple Health export imports are remembered for 30 days under Data health. Undo takes back the workouts that import added; a workout another source also recorded stays, without that recording. Daily readings from an export are not removed.
- **Possible duplicates.** Workouts that look like one session recorded twice but were not matched on their own are listed on the Sync page. Compare them (with both routes when they have them), put them together, or say they are not the same.
- **Compare routes.** On an activity with routes from more than one source, one map draws each in its own colour with a key, so you can see where they agree. The Compare page uses the same colours.

- **Read-only API keys.** On the Sync page, create a key that lets another app or script read your workouts (`/api/v1/activities`) and daily readings (`/api/v1/daily`). A read key can never send or change anything, and a token that sends data can't read through the API.

- **Import a Voyageur export.** Under Profile → Data, choose a file made by Export my data (from this server or another) and it is put back: workouts, routes and daily readings are matched, never added twice, and your own notes, tags and corrections return on workouts that have none yet. Strength sessions and photos are not part of an import.
- **Copy a backup's restore command** from the admin backups list.

### Changed
- **Clearer problems.** Errors are announced to screen readers. When the cause is being offline or a server hiccup, the message says so in plain words and offers a Try again button. Keyboard focus rings now show on links and expandable sections too.
- **Search follows your filters.** The sport, source and tag filters now apply to search results as well as the list.
- **The Nutrition empty state points to Health Auto Export first** and to the Sync page for the Shortcut, instead of the old long prompt.

### Fixed
- **Desktop: Activities and Home were squeezed.** The new sidebar and the old side panels shared a name, so the panels sat on top of the sidebar and the main column shrank to a sliver. Pages now use two columns until the screen is wide enough for three.
- **Rows of tabs that scroll fade at the edge** they continue past and open with the current tab in view, instead of cutting a word in half.
- **Page titles start at the same height** on every page, with or without a button beside them.
- **"How did it feel?" fits five choices on one row**, notes boxes fill their card, and the training plan form no longer cuts off its fields.
- **Compare with nothing chosen** explains what to do instead of showing "Activity not found".
- **Pull down to refresh works on every page**, not just the main ones, and reloads the page along with checking Garmin. It holds off only while you have something typed in that would be lost.
- **Long addresses wrap.** The Health Auto Export URL on the Sync page no longer runs past the edge of its card, and the card now mentions Include Route Data.
- **Heart rate labels** no longer wrap to three lines on an activity, and the profile picture placeholder is readable.

## [0.9.1] - 2026-12-08

### Added
- **Look at one source on its own.** On an activity, pick Garmin, Apple Health or a file to see only what that source sent: its figures, its own route on the map and charts, and a "How it came in" card (when it arrived, what device sent it, the type it used, and how many route points and heart rate samples came with it). Each source now keeps its own route, so you can check one against another.
- **Health Auto Export routes are read.** With Include Route Data on in the Workouts automation, the GPS route and heart rate come in with each workout and show under Apple Health.

### Fixed
- **Fewer workouts land in "Other".** Health Auto Export writes workout names with spaces and capitals, such as Core Training, High Intensity Interval Training, Mixed Cardio, Stair Climbing and Mind and Body, and Voyageur did not recognise those, so they all became Other. They now go to Strength, Cardio, Yoga & mobility and so on. Barre, dance, boxing, kickboxing, martial arts, step training and water fitness are placed too. A workout the source itself calls Other still shows as Other, and a sport you changed by hand is kept.

## [0.9.0] - 2026-12-08

### Added
- **A bell with your notifications.** It sits in the top corner of every page with a red count of what is new. Tap it to see friend requests (with Accept and Deny right there), kudos and comments on your workouts, friends joining your challenges, challenge invitations (with Join) and how you placed when a challenge ends. Admins also see sync failures, accounts that need to reconnect Garmin, new members and a newer release if you have pressed Check for updates. Opening the list clears the count. Nothing new is stored per notification: they are worked out from kudos, comments, requests and challenges that already exist.
- **Customize your tab bar.** In More, pick up to 4 pages to pin and put them in the order you like. More is always the last tab and holds everything else. Tabs remember the view you last used in each area.
- **Health Auto Export works as a source.** Point its REST API automation at `/api/ingest/apple` with your Bearer token and Voyageur reads its metrics (steps, resting heart rate, HRV, sleep, weight, VO₂ max, blood pressure and food) and workouts, converting pounds, miles and kilojoules. Sends can be up to 32 MB, which covers a week with routes. The Sync page explains the setup. Your Shortcut keeps working.
- **Find people.** The invite and friend tools that lived inside Profile now have their own page in the Friends row.
- **On a wide screen, a sidebar** lists every page in groups, always in view.

### Changed
- **The tab bar is now Today, Activity, Health, Friends and More.** Each area keeps its views in one row at the top: Activity holds List, Calendar, Progress, Records, Heatmap, Segments and Strength; Health holds Journal, Body, Nutrition and Day; Friends holds Friends, Challenges, Compare and Find people. Plan, Sync, Profile, Year in review and Admin are under More. Compare now shows the Friends row.
- **The Shortcut's reply now shows how many days of food arrived** (`counts.nutrition`), so you can tell whether the nutrition steps worked.

## [0.8.16] - 2026-12-07

### Changed
- **The week streak now works like Strava's.** A week (Monday to Sunday) counts when it has at least one activity of a minute or more, of any sport. Before, you had to hit your weekly workout goal every week, and with no goal set there was no streak at all. Your goal still drives the ring and the midweek reminder, but it no longer breaks the streak. The week in progress never breaks it, and a week marked as time off is still excused. The Sunday reminder now only appears when nothing has been logged that week.

### Added
- **Nutrition.** Voyageur now keeps the food you eat each day: calories, protein, carbs, fat and fiber. It reads them from Apple Health, so MyFitnessPal, Cronometer, Lose It and any other food app that writes to Health work. The Shortcut sends a `nutrition` list (each item has a `date`, a `type` such as Dietary Energy, Protein, Carbohydrates, Total Fat or Fiber, and a `value`), and samples from one day are added together. A new Nutrition page (beside Journal and Body) shows today and your 7 day averages, where the calories come from, calories in and out (the burn is an estimate from your weight, height, age and sex plus your workouts' calories), charts with the date range chips, and a Fueling your long runs table with the carbs eaten the day before and the protein the day after each run of 90 minutes or more. The Overview gets a Food today tile.
- **A 7 day range on the day-by-day pages.** The shortest range was 30 days. Ranges now also count exactly the days you pick, so 7 days shows 7 days, not 8.

## [0.8.15] - 2026-12-07

### Added
- **Tap any score to see how it is worked out.** Recovery, Strain, Sleep, Energy Bank and Stress (and the Readiness card) open the same popup as Body age: what goes into the score today, how many points each reading adds or takes off, how to improve it, the most it can reach, and a chart of the last 90 days with the usual date range chips.

### Changed
- **The day-by-day pages fold the day list and Sync health under the chart.** The tiles and chart come first, and "Day by day" and "Sync health" open with a tap.

### Fixed
- **A gap beside the right-hand panel on wide screens.** On the day-by-day pages (Steps history and the others) the middle column was capped narrower than the space it had, which left a blank strip before the Training plan. It now fills the column.

## [0.8.14] - 2026-12-07

### Changed
- **A design polish pass across the app.** Checkboxes, the search box, date and time fields and the file pickers now use the app's green and rounded style. Journal, Body and Cycle keep to a readable width on wide screens, and the Calendar and yearly heatmap are centred. On phones the Activities tabs (List, Calendar, Heatmap, Segments, Strength) all fit instead of being cut off, and the Activities filters sit two to a row with the search box on top.

## [0.8.13] - 2026-12-07

### Changed
- **The day-by-day pages (Steps, Sleep, Resting HR, HRV, Weight, VO2 max, Stress) are redesigned.** Summary tiles for latest, average, highest and lowest, a larger chart, and the days grouped by month with a bar showing how each day compares and each source's value as a badge. They use the same tiles, bars and badges as the Overview.

## [0.8.12] - 2026-12-07

### Fixed
- **Wide screens no longer scatter cards.** Pages made of separate cards (Progress, Records, Steps history, Friends, Challenges) put each card in the next free column, so tabs, notes and cards ended up in odd places with gaps. The cards now flow in columns with no gaps, and the filter tabs, notes and titles span the full width. Steps history no longer shows a second range picker beside its own.

## [0.8.11] - 2026-12-07

### Added
- **Every time chart can show a shorter date range.** Line charts (weight, blood pressure, labs, pace, baselines, history and the new body age chart) and the weekly bar charts (sessions per week, weekly training time, recovery) have 1M, 3M, 6M, 1Y and All chips. A chip appears only when it would cut something, your last choice is remembered for the next chart, and a range with fewer than two points is greyed out. Charts that are not over time (day of week, by month, the plan) are unchanged.
- **Tap the Body age tile to see how it is worked out.** A popup lists each reading (resting heart rate, VO2 max, sleep, activity, steps and weight), how many years each adds or takes off, a goal and a tip for each, the best body age you can reach with the readings counted today, and which readings are not counted yet and what they need. It also draws body age at the end of each week for the last year, so you can see the trend.

## [0.8.10] - 2026-12-07

### Added
- **Sex and height for body age (both optional, in Profile).** With your sex saved, resting heart rate and VO2 max are judged against norms for women or men. With your height saved, your latest weight adds a small BMI factor. Leave them empty and the body age works as before.

### Removed
- **The Garmin fitness age lookup.** Garmin's Personal API does not offer it, so the "Garmin says N" note on the Body age tile could never appear. Syncs no longer ask for it.

## [0.8.9] - 2026-12-07

### Changed
- **The log now says why Garmin's fitness age is missing.** After each Garmin sync the log has one line: the value found, "no value in the answer" with the fields Garmin sent, or "not available" with the reason.

## [0.8.8] - 2026-12-07

### Fixed
- **Shortcut lists sent as text are now read.** Shortcuts often sends a list of dictionaries (blood pressure readings, say) as text with the objects joined together. The server now reads that as a list instead of rejecting it.

## [0.8.7] - 2026-12-07

### Fixed
- **Shortcut errors now say what the server received.** "metrics must be an array" now shows the type and the first few characters it got, so a Shortcut sending text instead of a list is easy to spot.

## [0.8.6] - 2026-12-07

### Fixed
- **A Shortcut with nothing to send no longer fails.** If a list in the Shortcut (steps, blood pressure and so on) was empty, because Health had no samples for those days, the server answered "metrics must be an array". An empty list, empty text or a missing field now simply means no data.

## [0.8.5] - 2026-12-07

### Added
- **Garmin's fitness age beside your body age.** When your Garmin connection provides its own fitness age, the Body age tile adds "Garmin says N" so you can compare the two. It is asked for once per sync and quietly skipped if the service has no answer, so syncing is not affected.

### Changed
- **Birthday instead of birth year.** Preferences now asks for your birthday, so body age uses your exact age instead of a year difference that can be almost a year out. It stays private on your server. If you had saved only a birth year, that still works and a note invites you to add the full date.

## [0.8.4] - 2026-12-07

### Fixed
- **Today's section no longer fails when you have set a heart rate maximum.** The strain score was handed your maximum in the wrong form, came out as "not a number", and the whole Today section (scores, streaks and goals) failed to draw and stayed on loading shapes. Strain now works with a saved maximum, and with the highest rate seen in your recordings when none is saved.

## [0.8.3] - 2026-12-07

### Changed
- **The server keeps finished Summary results ready.** The year's figures, today's scores and the side panels are kept per person and rebuilt quietly in the background (a couple of seconds after a sync, edit or import changes your data), so opening the Summary usually just reads a ready answer. A change always shows up on the next load.

### Fixed
- **A card that cannot be drawn now says so.** If one part of the Summary fails on your data, a red note shows the reason instead of the page waiting for ever.

## [0.8.2] - 2026-12-07

### Fixed
- **Today's scores load faster.** Scores, readiness and goals now read the last few months instead of your whole history, and streaks and "On this day" read only the dates they need. The figures are unchanged; on a large library this part went from about 0.7 s to 0.1 s the first time and from 0.15 s to 0.07 s after that.
- **The Summary asks the server less.** The page redrew itself as data arrived and asked for the recap and the weather again each time, up to three times over. Each is now asked for once.

## [0.8.1] - 2026-12-07

### Changed
- **The Summary fills in as it loads.** The year's figures appear as soon as they are ready; today's scores, streaks and goals (which read your whole history) follow, with a note saying they are still loading. Last time's copy shows first if there is one.

### Fixed
- **Slow requests show up in the log.** Any page request that takes a second or more is logged as a warning with its path and time, so `vy logs` can say which screen is slow.
- **Calendar matches your plan.** The calendar built its planned workouts without your recent mileage, shoes and wellness, so it could show different days or sessions than the Plan page. Both now use the same plan.
- **Phone calendar and calendar file match the plan.** The subscribed phone calendar and the downloaded .ics built the plan without your days off, other races or recent mileage, so they could show an old or different plan. They now use the same plan as the Plan page, and the phone feed asks your calendar app to check back every hour. (Phones decide when to refresh a subscription, so a change can still take a little while to appear. If you added the plan with the **Add to calendar** download, that is a one-time copy: subscribe to the calendar feed in Profile instead to keep it current.)

## [0.8.0] - 2026-12-07

### Added
- **Loading placeholders.** While a screen's data loads you now see grey shapes in the layout of what's coming (rings, figures, charts, lists and feed cards, including the side panels) instead of a bare "Loading…" line. They hold still if your device asks for reduced motion.

### Changed
- **Much faster Progress, heatmap and heart rate zones.** Each recorded route now keeps its highest heart rate, time at each heart rate and a thinned outline, so these pages no longer read every route on every visit. On a library of 4,400 activities Progress went from about 6.5 s to 0.35 s, the heatmap from 3.4 s to 0.1 s and weekly zones from 2.5 s to under 0.1 s. Routes recorded before this update are filled in quietly in the background after the first start (about a minute for thousands of routes).
- **The Summary shows instantly.** The last Summary you loaded appears straight away while the fresh figures load, and swaps in if anything changed. It is cleared when you sign out.

### Fixed
- **Plan start date can be today again.** Once a plan had a start date in the future (such as next Monday), the date picker would not let you go back earlier, even to today. You can now pick any day from today until the day before the race, and the Today button works.

## [0.7.9] - 2026-12-07

### Changed
- **A modern UI update.** A fresher green palette in light and dark, larger rounded cards, ring gauges, and the Overview now opens on today's scores instead of the year's totals.

### Added
- **Scores on the Overview.** Recovery, strain (0 to 10, from the day's training), and sleep (against your goal) as rings, with an Energy Bank that blends recovery, sleep, stress and strain. Stress comes from your Garmin when it has one and is estimated from resting heart rate and HRV otherwise. All are rules of thumb worked out from your own readings, not medical measurements.
- **Body age.** A rough guide from resting heart rate, VO2 max, sleep, steps and activity. Add your birth year under Profile, Preferences to see it.
- **Journal.** Log water, alcohol, caffeine, late meals, screens before bed, daylight, stretching, meditation, travel and stressful days, plus a mood and a note. After a few weeks, "What your nights say" shows how each habit lines up with your sleep, resting heart rate and HRV the next morning.
- **How did it feel?** on every activity: a five-step feel and a short note.
- **Day view.** A timeline of one day: scores, sleep and body readings, activities, strength sessions, blood pressure, the planned run and your journal. Step back and forward through days, or open any day from the calendar.
- **Training calendar.** Planned runs from your race plans now appear on the calendar beside what you did, with the plan in the day list.
- **Body log.** Blood pressure readings with an average and trend and the usual bands, lab results (one at a time or pasted) with your own reference limits and a trend per test, and optional cycle tracking with a usual length and a forecast. All private, never in the friends feed, and cycle tracking is off until you turn it on.
- **Blood pressure from Apple Health.** An export import now brings in readings, and a Shortcut can send a `bp` list (see docs/APPLE_HEALTH.md).
- **Muscle freshness and a plate calculator** on Strength, from your logged sets, plus a built-in exercise list to pick from and your cardio load for the week.
- **Weather on the Overview**, off by default. Turn it on in Preferences to see conditions near where you last recorded a route, with a matching tint. It sends a position rounded to about 10 km to Open-Meteo.
- **Widget feed** now includes recovery, strain, sleep score and energy.

## [0.7.8] - 2026-12-07

### Added
- **Illness feeds the plan.** When resting heart rate is up and HRV is down for a few days, Catching up on the plan page suggests swapping today's or tomorrow's hard session for rest or an easy run, and offers a free day to move it to.
- **Heart rate zones by week** and **Baselines** on Records: twelve weeks of time in each zone, resting heart rate and HRV against your own 28-day average, and weekly weight beside running pace.
- **Heat-adjusted pace.** When an activity has its weather looked up, it shows roughly how much slower the heat made you and the pace you would likely have run in cool weather.
- **Routes you repeat** on Records: runs, rides and walks that start in the same place and cover about the same distance, with how many times, last time and best pace.
- **Saved filters** on the Activities page: save a sport, source and tag together and bring them back in one tap.
- **Merge and split.** Select 2 to 6 activities and Merge them into one. On an activity with several recordings, split one off into its own activity. Later syncs keep them as you left them.
- **Garmin workout files.** Each planned run has a download for a .fit workout file with warm-up, repeats and pace targets. Copy it to the GARMIN/NewFiles folder on your watch over USB. It follows the FIT format but has not been tried on a watch.
- **Push alerts** (for phones with reminders turned on): a heads-up when the illness warning shows, and a one-line recap on Monday.
- **Widget feed** now includes this week's distance, your weekly distance goal and the next race.
- **Careful start** pacing on the race day plan: the first third about 3% slower.

### Changed
- The activity page's "What was recorded" section is replaced by **All the data**: every figure we hold, with each source's own values beside what the app counts, plus figures from the route (fastest stretch, heart rate range, highest and lowest point, descent).

## [0.7.7] - 2026-12-07

### Changed
- The Month tab is gone. The Summary page has a time frame picker instead: this year, this week, last 7 days, this month, last month, last 30 or 90 days, last 12 months, all time, or your own dates. Every period shows totals against the stretch just before it, a sport dropdown (with kinds such as trail and treadmill), a chart by day, week or month, the weeks table, a sports breakdown and highlights. Old Month links open this month.

## [0.7.6] - 2026-12-07

### Added
- **More detailed activity types.** Each activity now has a kind within its sport, read from the type your watch or phone recorded: road, trail, track, treadmill or virtual runs; road, mountain, gravel, indoor or e-bike rides; pool or open water swims; and more. Kinds always count toward their sport in every total. The Activities filter, the year and Month dropdowns and the activity page show them.
- **Ball sports.** Basketball, volleyball, soccer, tennis, pickleball, golf and other team and racquet sports now have their own group instead of landing in "Other". Existing "Other" activities are re-read on start-up.
- **Change an activity's type**, one at a time from Fix or annotate, or many at once with Select, then Change type. The change survives later syncs.
- **Gear for anything.** Shoes, bikes, watches and other gear each have a default activity type (a sport or one kind of it) and an "added on" date. Mileage is every matching activity since that date. Shoes still go to the newest pair in use.
- **Sync health** on the History pages: when each value last arrived, days missing lately, and days where two sources disagree.
- **Year pace**: "On pace for" shows where your year ends at the current rate.
- **Race predictor** with equivalent 5K, 10K, half and marathon times from your recent runs, and a chart of your best 5K equivalent over time (Records).
- **Your week** recap on Home: last week against the week before, with a note to go easy when resting heart rate is up and HRV is down for a few days.
- **Fitness trends** (Records): efficiency (metres per heartbeat) by month and your pace after short and long nights of sleep.
- **Tags** on activities, with a tag filter on the Activities page.
- **Export** all activities as CSV (Settings), and a route as GPX from its activity page.
- **Light, dark or match my device** in Settings.

## [0.7.5] - 2026-12-07

### Added
- The year overview and the Month page have an activity type dropdown above the totals. Pick "All activities" or one type (running, cycling, walking and so on) to see its sessions, distance, time and climbing. Only types that add to your distance are listed.

## [0.7.4] - 2026-12-07

### Added
- Training plan: tap how each finished workout felt (very easy to very hard). Three hard-feeling workouts in a row suggest easing off.
- Training plan: a warning when the last 7 days are more than 30% above your usual week.
- Training plan: cross-training days (up to three), shown on those rest days and counted as done when you log a ride, swim, row, strength or similar session of 20 minutes or more.
- Training plan: how much of the plan you have done so far, and a forecast finish time from your latest tune-up or best recent run.
- Training plan: a "What if?" box for trying another goal time, and a "Hot day or treadmill?" box that adjusts your paces.

## [0.7.3] - 2026-12-07

### Added
- Training plan: the plan now looks at your running over 4 weeks, 12 weeks and the past year. After a break that follows a strong stretch, it starts gently from about half of your best recent weeks and rebuilds faster than it would for a new runner, and says so under "How it was worked out".
- Training plan: tune-up races (a 5K or 10K on the way to a half, a 10K and half before a marathon) with the time that would match your goal, and what a result you have already run points to for the race. One tap adds a tune-up to the plan.
- Races can be marked A (main goal) or B (tune-up). A B race sits in the plan as a race day with the day before kept free.
- Training plan: a race day plan with splits for your goal time (even, or with a faster second half), fuel reminders and a race week checklist.
- Training plan: a warning when the pair of shoes you are using will pass its limit before the race.

## [0.7.2] - 2026-12-07

### Added
- Training plan: a "Plan vs what you ran" chart with planned and actual distance for each week, and how many weeks reached 80% of the plan.
- Training plan: a "Catching up" card. For missed workouts it suggests skipping or moving them (missed miles are never added on top), and after several missed workouts it offers to rebuild from today.
- Training plan: days you mark as rest, illness or injury no longer count as missed. After 3 or more days off for illness or injury, it suggests easing back in.
- Training plan: weeks are labelled Base, Build, Peak, Cutback week, Taper and Race week.

## [0.7.1] - 2026-12-07

### Added
- Goals now say what is still needed: what is left, a daily share, a weekly share for month and year goals, and about how many of your usual workouts that is (for example "12.4 mi to go: 3.1 mi a day for 4 days. Or about 2 runs of 6.2 mi, your usual"). It works for any sport or all sports.

### Changed
- Plan levels now use Hal Higdon's names: Novice 1, Novice 2, Intermediate 1, Intermediate 2, Advanced 1 and Advanced 2. The schedules are still Voyageur's own, not Hal Higdon's published plans. Plans saved with the old names move to Novice 1, Intermediate 1 and Advanced 1.
- Saving or rebuilding a saved plan now always asks you to confirm first.

## [0.7.0] - 2026-12-07

### Added
- History page for every daily value (steps, sleep, resting heart rate, HRV, weight, VO₂ max, stress): each day with what Garmin and Apple reported, which one the app used, and a ⚠️ where two sources are more than 20% apart. Open it from "See every day" on the steps and sleep cards, or "Every day" on a Body tile.
- Activities: an "Imported from" filter next to the sport filter (Garmin, Apple, both, or added by hand), in the list, the cards and search.
- Activities: a Select button to tick several activities and remove them at once. Removed activities can be restored from the Removed list.

## [0.6.0] - 2026-12-07

### Fixed
- Apple Health sync accepts `metrics` and `workouts` sent as a single item, a list inside a list, or JSON text, which the Shortcuts app often produces.

### Added
- Month in review: a new Month tab on Home with totals against the month before, a day-by-day distance chart, weeks, sports and the biggest days. Step back and forward through months.
- Home: this week so far next to the same days a year ago (sessions, distance, time).
- Plan: a short note on any workout (Change → Add a note). It shows on the plan, in today's workout and in the calendar feed.

### Changed
- Apple Health doc: what to do when the Shortcut says Health access to Steps is off.
- The evening goal reminder now also speaks up earlier in the week when your weekly workout goal is getting tight (at most one spare day left), not only on Sunday.

## [0.5.3] - 2026-12-07

### Added
- Sync: an admin can paste one shared iCloud Shortcut link. Everyone then gets an **Add the Shortcut** button, **Copy server address** and **Create token and copy**, instead of building the Shortcut by hand. (iPhones only import Apple-signed Shortcuts, so a file cannot be sent straight from the server; the docs explain the one-time setup.)

## [0.5.2] - 2026-12-07

### Changed
- New accounts start with US units (miles, feet, pounds, °F). Anyone can switch to kilometres in Profile → Preferences. Existing accounts keep the units they had.

## [0.5.1] - 2026-12-07

### Added
- Year in review has a distance side: your farthest month by distance, average pace and speed, your biggest distance week, and the days your running total passed round numbers (100, 250, 500, 1,000 and so on, in your units).

### Changed
- The year in review now shows distance before time, compares with last year by distance first, and the share image charts distance by month, with a labelled caption.

## [0.5.0] - 2026-12-07

### Added
- Search on Activities: find workouts by title, sport, month or date.
- Shoes and gear on Profile → Goals: mileage per pair, a bar towards the replace-after limit, retire and remove.
- Race-day pacing on the Plan: an even pace and an easy-start version, with split times, from your goal or your predicted time.
- The plan warns on a hard day (tempo, intervals, long run) when today's readiness is low.

### Changed
- Apple Health Shortcut recipe: choose one device as the step source, so steps are not counted twice, and a note that routes come only from the export import.
- Tests now cover uploading a route for an imported Apple workout.

## [0.4.12] - 2026-12-07

### Changed
- Profile is split into Account, Preferences, Goals, Connections and Data tabs, one column each, instead of one long page.
- The phone tab bar is now a solid bar along the bottom, so nothing shows through it while scrolling.

## [0.4.11] - 2026-12-07

### Added
- Choose your app icon on Profile: Forest, Daylight, Night or Golden hour. Applies to this device; add the app to your home screen again to change its icon.

### Changed
- New app icon: mountains over a lake with a low sun, drawn in flat shapes.

## [0.4.10] - 2026-12-07

### Added
- Profile pictures. Choose one on your Profile page; you and your friends can see it (on your profile and on
  workout cards). Pictures are made square and small, with camera details dropped.
- A Save plan button in Plan setup.

### Changed
- Small touch details: buttons and tabs answer a press, colors ease between states, and dialogs fade in. All of it is off for people who ask for reduced motion.
- The Friends tab is gone from the main menu. Friends' workouts are in Activities, with Manage friends and
  Challenges links there.
- Overview, Activities, Progress and Records share one layout, with your week, goals and plan at the sides.
- Signed-in devices and recent account activity are tucked away under Advanced on the Profile page.

### Fixed
- In the evening, the server counted tomorrow as today, so a new week and a plan's build date came a day early. Pages now use your own date.
- A plan now starts on the start date you chose. For a race more than 24 weeks away it used to begin later than the date shown; plans now cover up to 52 weeks.

## [0.4.9] - 2026-12-07

### Added
- A Plan section in the main menu. Choose the start date, the days you run and the long run day, check what a
  change does, then rebuild the plan. Rebuilding keeps past weeks. Weeks are shown with a distance chart and a
  today's-workout card with warm-up, main set and cool-down.
- Workouts are checked off from your synced runs (done, short, done on another day, missed). Move a workout to
  any day or week, skip it, change its distance or mark it done. Moving onto a day that has a workout asks
  whether to move that one too or keep both. Hard sessions back to back are flagged.
- Activities moved into Home beside Overview, Progress and Records, with a Mine | Friends switch. On a wide
  screen there are side panels for your week, goals and the plan. Pages now use the whole screen.
- Photos from the author's travels on the sign-in page, and a theme taken from them.

### Changed
- The friends feed shows only your friends. The feed lives in Activities; the Friends page keeps people and challenges.
- A built plan no longer changes when a run syncs or the date moves on. Existing plans are fixed from the day of this update.
- The race planner moved from Progress to Plan.

## [0.4.8] - 2026-12-04

### Added
- A friends feed: your own and your friends' workouts from the last 90 days as cards, with kudos and comments.
- Activities have a detailed card view as well as the compact list.
- Race plans have a level (automatic, beginner, intermediate or advanced), a choice of running days and long
  run day, and a session for every day with paces.
- A training plan can be downloaded as a calendar file for iPhone or Android. The calendar feed now carries
  every training day.

### Changed
- Friends can now see workout names, route maps (without the first and last 200 m) and photos. This is on by
  default; switch any of them off under Profile, Friends. Heart rate, sleep, weight and steps stay private.

## [0.4.7] - 2026-12-04

### Changed
- A new look in light and dark: large titles, rounded cards, a floating tab bar on phones and segmented switches.
- Home is now Summary, with an open readiness gauge, goal tiles two across on phones, and a chart of training minutes for each day this week.
- An activity shows its map first, with its figures together in one card.
- Records lists race times in one card and can show all, running or strength records.
- The emoji are back.

## [0.4.6] - 2026-12-04

### Changed
- Every graph has labelled axes.
- A calmer look: no emoji, gradient cards or all-caps labels, lighter text weights, larger small print, and less animation in the year in review.

### Fixed
- Year in review bars near the tallest one all looked the same height.
- An exercise trained on a single day showed an empty graph.

### Fixed
- A race time you entered now replaces an estimated (≈) one even when the estimate is faster, on Records
  and in the year in review.

## [0.4.5] - 2026-12-04

### Added
- Enter your own records in Profile. Voyageur finds the workout each came from, and they count even
  without one.

### Fixed
- The Sync page no longer blinks while Garmin is syncing, and a restart during a sync no longer leaves it
  showing as still syncing.

### Changed
- Records now leave out only workouts recorded as indoors. Outdoor runs and walks count with or without
  GPS, as do workouts added by hand. Re-import your Apple Health export to mark its indoor workouts.
- Strength records are a compact list: one line per lift, details on tap, and the six most trained first.

## [0.4.4] - 2026-12-04

### Added
- Remove a single recording from an activity that holds several, keeping the others.

### Fixed
- A recording many times longer than another, such as a watch left running, is no longer merged with it.

## [0.4.3] - 2026-12-04

### Added
- Garmin sync imports the sets, repetitions and weights of strength workouts into the strength log, where
  sessions can be edited and exercises renamed. Edits made in Garmin Connect are not carried over.

### Fixed
- Treadmill and other indoor runs no longer produce false records or splits: their splits now follow the activity's total distance, including a treadmill
  calibration entered afterwards.

### Changed
- Records, race distances and the year in review's big days count GPS workouts, pool swims and strength
  sessions. Treadmill and other indoor cardio is left out.
- Tap a record or an achievement to open its workout.
- Strength records for each lift: heaviest weight, one-rep max, most volume and most bodyweight reps,
  plus your longest strength session.
- Maps are always shown; the Show map and Hide map buttons are gone. OpenStreetMap can see the area you view.
- The heatmap is larger and opens around your current location (if you allow it), or your latest route.

## [0.4.2] - 2026-12-04

### Added
- Point at or tap a bar in "Sessions per week" or "Distance by month" to see its numbers.
- Sports can be compared by hours or by distance.
- Garmin sync now brings in routes (with elevation and heart rate) for your activities, including past ones.

### Changed
- The year's totals sit at the top of Home, right under the year in review.

## [0.4.1] - 2026-12-04

### Added
- Heatmap of all your routes, repeats of the same route, your own segments, and side-by-side comparison.
- Weather for a workout with a route (looked up only when you ask, from Open-Meteo).
- A share image for a single workout.
- Evening streak reminders as phone notifications, a private calendar feed, and a Scriptable widget.
- Monthly step challenges between friends, shared only by joining.
- Off-server backups: each backup can also be copied to a WebDAV folder (Admin, Jobs & backups).
- Week-by-week training plan for each race, a strength log, and photos on activities (location data removed).

### Changed
- Redesigned Home: readiness and this week at the top, goals as ring cards, the year's totals in one panel.
- Challenges are started from a button that opens a pop-up.
- All goals are set in Profile and shown on the Home dashboard.
- The readiness score only appears once today's data has synced.
- Cleaner race records, with each year at a glance.

## [0.4.0] - 2026-12-04

### Added
- Daily step goal on Home with your current and best streak, today's progress and the last 14 days.
- A street map under a workout's route (OpenStreetMap, shown when you ask for it), with zoom and drag.
- The Apple Health export import now brings in workout routes.
- Sleep and weekly workout streaks, and rest, illness and injury days that protect streaks.
- Readiness score, fitness and fatigue chart, weight goal, "on this day" and heart rate zones.

### Changed
- The year in review is only available during December, for that year.

## [0.3.0] - 2026-12-04

### Added
- Import GPX, TCX and FIT files or a Strava export ZIP: route line, elevation, heart rate, splits and
  exact best efforts. Files are read on your device, and no map service is contacted.
- Two-step sign-in (authenticator codes and recovery codes) for password accounts.
  An admin can turn it off from the server with `voyageur disable-2fa EMAIL`.
- Friends: kudos and comments on shared workouts, and monthly challenges that people choose to join.
- Progress: goals with an on-pace check, a race planner with countdown, training load and recovery trends.
- Records: all-time bests at race distances, longest efforts, and achievements.
- Optional emails: a warning when syncing stops, and weekly or monthly recaps.
- Admin: check for a newer release.
- Activity pages: tap a workout to see pace or speed, heart rate, energy and what each source recorded.
- Fix an activity's name, sport, distance, time or climb. Corrections survive later syncs.
- Add activities by hand, with private notes and an effort rating on any activity.
- Remove a bad recording from your totals, and restore it later.
- Calendar: a month view and a year heatmap.
- A refresh button on Home, Activities, Friends and Sync that checks Garmin and reloads the page.
- Swipe down from the top to refresh in the installed app.
- Year in review: distance split into run, bike, walk and hike (indoor and outdoor together).
- Year in review: your first and fastest 5K, 10K, half marathon and marathon of the year, marked
  when they are also a first or a best on record.

## [0.2.1] - 2026-12-04

### Changed
- Phone layout: bottom tab bar with icons (Admin moves to the top), tighter cards, readable charts,
  and tables and admin pages that fit the screen.

### Fixed
- The header no longer slides under the iPhone status bar.
- An old cached script could hide new features after an update. Each build now has its own addresses,
  and the installed app reloads itself when it returns to a newer version.
- A cut-off Apple Health ZIP now says it is incomplete and how to import it anyway.

## [0.2.0] - 2026-12-04

### Added
- Friends: a Friends page with each friend's week, streak, year totals and recent workouts.
- Invitations from your profile, by email or as a one-time link, valid for 7 days.
- A personal custom link (`/friend/your-name`); people who open it send a request you approve.
- Sharing choices: week, streak, session count, distance, time and recent workouts can each be
  turned off. Health metrics are never shared.
- Admin → Email: SMTP settings (password stored encrypted) with a test email.
- Admin setting for whether every member's invitations can create new accounts (off by default).
- Version numbers in GitHub: this changelog, automatic tags and releases, and checks on pull requests.

### Changed
- The version in `package.json` now follows the Git tags (it read 1.0.0 while the tag was v0.1.0).

### Fixed
- On phones the tab bar now sits at the bottom of the screen as intended.

## [0.1.0]

First tagged version: Garmin and Apple Health syncing without duplicates, dashboard, year in review,
profile, admin page, audit log, backups, `vy update` with rollback, one-line Proxmox setup, and
local password accounts that can be linked to Authentik.
