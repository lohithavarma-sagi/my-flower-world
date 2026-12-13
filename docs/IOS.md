# What iOS allows, and what this app does

The goal was an "interactive layer" on the iPhone. This note records what iOS permits and how the app gets as close as it can. Checked against Apple's documented behaviour as of late 2026. Re-check after major iOS releases.

## Summary

| Wish | Possible on iOS? | What this app does |
|---|---|---|
| Sloka appears automatically when the phone unlocks | **No.** No app, native or web, may launch itself or draw over the Home Screen or Lock Screen on unlock. | Optional **morning notification** at a time you choose. Tap it and the sloka opens. Also: open the app from the Home Screen, and it starts on today's sloka. |
| Notification every ~4 hours | **Yes** (web push for Home Screen web apps, iOS/iPadOS 16.4+) | Server-sent push every N hours (1–12, default 4), with quiet hours. |
| Tap notification → special screen | **Yes** | Opens the *Jai Shree Ram* screen; tap → *Hare Krishna*; tap → back to your previous screen in the app. |
| "Close the app and return to what I was doing" | **No.** iOS apps can't close themselves (Apple rejects apps that call `exit()`), and web apps can't either. | A calm finish screen with a reminder to swipe up. Within the app, the Jai interaction returns to the screen you were on. |
| Lock Screen / Home Screen widget with today's sloka or bouquet | **Only for native apps** (WidgetKit). PWAs can't add widgets. | Not included. See "Native upgrade path" below. |
| Background work while the app is closed | Not for web apps on the phone itself | Done **on the server**: EventBridge Scheduler runs every 15 minutes, and bouquets are created and saved even when the phone is off. |
| Notifications when a bouquet is ready | **Yes** (web push) | Yes, with an on/off setting. |
| Save bouquet to Photos | **Yes** via the share sheet | "Save image" opens the share sheet, which offers *Save Image*. |

## Why a PWA (and not native) for now

- **Builds from this Windows PC.** Native iOS apps need a Mac with Xcode, and you need the Apple Developer Program ($99/year) to keep the app installed. Free provisioning expires after 7 days.
- **Covers the core experience.** Since iOS 16.4, Home Screen web apps get real push notifications with permission prompts and notification taps that open a chosen screen. They also run full screen without Safari's address bar and work offline.
- **Shared backend.** Scheduling, AI and storage live on AWS, so a native app could be added later with the same API.

## Requirements on the iPhone

1. iOS/iPadOS **16.4 or later**.
2. Open the app's URL in **Safari** → **Share → Add to Home Screen**.
3. Open it **from the Home Screen icon** (notifications don't work inside a Safari tab).
4. Tap **Enable notifications**. iOS only shows the permission prompt after a tap, and the app never asks on its own.
5. Notifications follow your Focus modes and Notification Summary settings like any other app's.

## Native upgrade path (optional)

For widgets, a small SwiftUI app could:
- add a **Lock Screen / Home Screen widget** (WidgetKit) showing today's sloka or latest bouquet, read from `GET /api/bouquets/latest`, plus a bundled copy of `gita-verses.json`;
- schedule the 4-hourly reminder as **local notifications** (`UNUserNotificationCenter`), which keeps working offline;
- reuse every API endpoint in [API.md](API.md) unchanged.

This needs a Mac with Xcode and an Apple Developer account. Ask before starting it.
