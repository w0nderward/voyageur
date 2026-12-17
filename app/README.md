# Voyageur for iPhone (TestFlight)

A thin iPhone app built with [Capacitor](https://capacitorjs.com). It asks for the address of **your own Voyageur server**, remembers it, and opens it full screen. Everything else is the normal Voyageur web app, so the server needs no change. This folder is separate from the server and has its own dependencies; the server stays dependency-free.

**Status: written on Linux, never built or run.** The steps below follow Capacitor's current docs, but expect to fix small things the first time on your Mac. In particular, check that your server opens inside the app and does not jump out to Safari (see "If it opens Safari").

## What you need
- A Mac with **Xcode 27 or newer** and **Node 24 or newer** (Capacitor 9's stated minimums as of 2026-12-17: https://capacitorjs.com/docs/getting-started/environment-setup). Install the command line tools with `xcode-select --install`.
- A paid **Apple Developer Program** membership (TestFlight is part of it).
- A reverse-domain **bundle ID** you choose, such as `com.yourname.voyageur`.

## First build
1. `cd app && npm install`
2. Open `capacitor.config.json` and set `appId` to your bundle ID.
3. `npm run add:ios` (adds the Xcode project under `ios/` and patches `Info.plist`: plain http on your home network, the local-network sentence, and the standard-encryption answer for export compliance).
4. `npm run assets` (makes the app icons from `assets/icon-only.png`).
5. `npm run sync` then `npm run open` (opens Xcode).
6. In Xcode choose the **App** target, then **Signing & Capabilities**: tick *Automatically manage signing* and pick your team. Set the version (1.0) and build (1) on the **General** tab.
7. Plug in your iPhone, choose it as the run target and press Run. Enter your server address on the first screen.

## Send it to TestFlight
1. In App Store Connect (appstoreconnect.apple.com) open **Apps → + → New App**. Pick the same bundle ID.
2. In Xcode choose **Any iOS Device** as the target, then **Product → Archive**. When the Organizer opens: **Distribute App → App Store Connect → Distribute**.
3. After Apple finishes processing (minutes to an hour), the build shows under **TestFlight** in App Store Connect.
4. **Internal testers:** add people who have a role on your App Store Connect team (up to 100) under *TestFlight → Internal Testing*. Install the TestFlight app on the iPhone and accept the invite. No review.
5. **External testers** (anyone else, up to 10,000): create an *External Testing* group and add the build. The first build goes through Apple's Beta App Review. You must fill in the beta app description, a feedback email and review information. Reviewers cannot use the app without a server, so give them the address and a sign-in for a demo Voyageur.
6. Builds stop working for testers **90 days** after upload. Raise the build number and archive again to keep testers going.

## If it opens Safari instead of staying in the app
The app lets the web view go to any address (`server.allowNavigation` is `["*"]` in `capacitor.config.json`) because every person's server is different. If a build still jumps to Safari, list your server's host there instead, for example `["voyageur.example.com"]`, then `npm run sync` and rebuild.

## Changing the server
While the app is opening a server it shows a **Change server** button. If the server cannot be reached it offers **Try again** and **Change server**. There is no way to change it from inside Voyageur itself; delete and reinstall the app as a last resort.

## Not included yet
- **Apple Health sync from the app.** That needs a HealthKit plugin, the HealthKit capability and privacy strings, and testing on a real phone. Until then, use the Apple Health Shortcuts or Health Auto Export as today.
- **App Store release.** Apple can reject apps that are only a wrapper around a website; TestFlight is the goal here.
- Push notifications.
