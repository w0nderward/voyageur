# Strava, Google Health (Fitbit), Oura, Polar, WHOOP and Withings

Voyageur can pull workouts and daily readings from these services. **Strava, Oura, Polar, WHOOP and Withings:** each person
makes their own app on the service and pastes its Client ID and Secret into Connections (under More) → the
service, then signs in. Your app is yours alone: it is stored encrypted, nobody else (the admin included)
can use, see or change it, and adding or removing yours never affects anyone else. **Google Health:** an admin
adds one app for the whole server, then everyone signs in to their own account.
Every app uses the same redirect address, shown on its card.

Voyageur stores the client secret and each person's tokens encrypted, never in logs. The redirect address to
register is shown on each card and looks like `https://your-address/api/oauth/strava/callback`.

## Strava (also covers COROS, Suunto, Polar, Wahoo, Zwift)
Anything those apps send to Strava comes through here, so this is the way in for COROS and Suunto, which do not
offer personal API access of their own.
Strava requires a paid Strava subscription to create an API app. Without one, use Apple Health (many watch apps write to it) or the Activity files import with Strava's data export ZIP instead.
1. Strava → Settings → My API Application. Create an app; Authorization Callback Domain is your Voyageur address.
2. Paste the Client ID and Client Secret into Voyageur. Then press Connect Strava.
Note: a new Strava app starts with room for one athlete (you). After setting it up, upgrade it to 10 athletes from your Strava API settings page (no review needed). More than 10 needs Strava's approval, which is at their discretion and can be slow.

## Google Health (Fitbit, Pixel Watch)
1. Google Cloud Console: create a project, enable the Google Health API, make an OAuth client of type Web application, and add the redirect address.
2. Publish the app (it may stay unverified, up to 100 users). In Testing mode Google ends the sign-in every 7 days.
3. Paste the Client ID and Secret into Voyageur, then Connect. Fitbit accounts must be moved to a Google account first.
Reads activity, sleep, steps, resting heart rate, HRV, weight and VO₂ max. Read-only.

## Oura
1. cloud.ouraring.com/oauth/applications: create an application and add the redirect address.
2. Paste the Client ID and Secret into Voyageur, then Connect. A Gen3 or Ring 4 needs an active Oura membership.
Reads workouts, sleep, resting heart rate, HRV, steps and VO₂ max.

## Polar
1. admin.polaraccesslink.com: sign in with your Polar Flow account, create a client, enable exercise data, and add the redirect address as the authorization redirect URL (free, no review).
2. Paste the Client ID and Secret into Voyageur, then Connect. Polar only keeps about the last 30 days of workouts available, so older ones cannot be fetched. Workouts only.

## WHOOP
1. developer.whoop.com: sign in with your WHOOP account, create an app, give it the scopes `read:workout`, `read:sleep`, `read:recovery`, `read:cycles` and `read:profile` (Voyageur also asks for offline access, which WHOOP needs to hand out a refresh token), and add the redirect address shown on the card.
2. Paste the Client ID and Secret into Voyageur, then Connect. Workouts, sleep time, resting heart rate and HRV come in; recovery and strain scores are worked out by Voyageur from the data.
3. Optional, for fast updates: in the WHOOP app page set **Webhook URL** to the address on the card (model version v2). WHOOP then tells Voyageur when there is new data and Voyageur fetches it. This needs your server reachable from the internet over HTTPS. Voyageur checks WHOOP's signature with your app secret, stores nothing from the message, and still syncs every few hours in case a message is lost.

## Withings
1. developer.withings.com/dashboard: create an app (Public API, no contract) and add the redirect address shown on the card.
2. Paste the Client ID and Secret into Voyageur, then Connect straight away (Withings' sign-in code lasts 30 seconds). It asks for `user.metrics`.
3. Weight and VO2 max come in, one reading a day (the last). Withings tokens last 3 hours and refresh by themselves; the refresh token lasts a year. There is no webhook (Withings does not sign them), so it syncs every few hours.

## COROS, Suunto and other apps
COROS only gives its API to approved companies and Suunto only to partner-program companies, so neither can be connected directly. Connections has a guide for each under **Other watches**, and one for other apps, explaining the routes that work: the app's Apple Health sync with the Apple Health Shortcuts, or exporting FIT/GPX files into Activity files.

## Fast updates (webhooks)
WHOOP needs you to paste the webhook address into your WHOOP app. For Oura and Polar, Voyageur registers it for you when you connect, as long as `APP_URL` starts with `https://` and the server can be reached from the internet. Polar allows one webhook per app: if you already made one, delete it at admin.polaraccesslink.com first. Whatever the service sends is only a "new data" signal: Voyageur checks its signature, ignores the contents and fetches your data again. The sync every few hours stays as the fallback.

## How it behaves
- An admin can switch any service off for everyone (switch on its card). Off means no connecting and no syncing; existing sign-ins and data stay.
- Each card shows how many workouts and daily values the service has brought in, and from when.
- Each sync runs every few hours. **Re-sync** is on each source's row in Connections, and **Full re-sync** inside the row.
- A workout also recorded by Garmin or Apple Health is counted once (same matching as those two). Which source wins
  follows your priority, with the new services after Garmin and Apple Health.
- Disconnecting keeps your data unless you tick the box to delete it.
