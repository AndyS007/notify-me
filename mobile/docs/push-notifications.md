# Push Notifications

End-to-end flow:

1. Device A captures an Android system notification via the notification
   listener service.
2. `syncUnsynced` in `src/services/sync-service.ts` POSTs it to
   `/notifications/batch` on the backend.
3. Backend persists the notification, then fans it out via the Expo Push API
   (`https://exp.host/--/api/v2/push/send`) to every _other_ device of the
   same user that has a registered `expoPushToken`.
4. Device B receives the push. `initPushNotifications()` in
   `src/services/push-service.ts` shows it as a system notification. The
   listener in `app/(home)/_layout.tsx` also triggers `pullRemoteNotifications`
   so the list reflects the new item when the user opens the app.

## Android setup (required)

The Android build ships Expo's Firebase server key automatically when the app
is built through EAS with `eas build`. For a _local_ dev client build to
deliver pushes you must either:

- Run `eas build --profile development --platform android` so EAS injects the
  `google-services.json` it manages, **or**
- Add your own Firebase project and drop `google-services.json` into
  `android/app/` before running `expo run:android`.

Without Firebase credentials, `getExpoPushTokenAsync` still returns a token
but pushes will not be delivered to the device.

## iOS setup (TODO — skipped until Apple Developer account is available)

The codebase is prepared — only credentials and a build are missing.

Checklist:

- [ ] Enroll in the Apple Developer Program.
- [ ] In the Apple developer console, create an APNs Auth Key (.p8) with the
      "Apple Push Notifications service" capability.
- [ ] Upload the key to EAS:
      `eas credentials` → iOS → Push Notifications → Add a new key.
- [ ] Run `eas build --profile production --platform ios`. The
      `expo-notifications` config plugin already adds the push entitlement.
- [ ] If silent / background pulls are desired, add
      `"UIBackgroundModes": ["remote-notification"]` under `ios.infoPlist`
      in `app.json` and set `_contentAvailable: true` on outbound Expo
      messages from the backend.
- [ ] Request notification permissions on first launch — already handled by
      `registerForPushTokenAsync()`.

No source changes should be needed beyond the entitlement/credential work.

## Browser delivery on Render

The signed-in Expo web app requests a single-use ticket with Clerk and
redeems it in the first WebSocket frame at `/browser/socket`. A committed
batch of new notifications sends a sync signal. Foreground tabs pull from
the existing revision cursor on that signal, reconnect and return to focus.
Tickets and sockets live on one backend instance. Before scaling horizontally,
move ticket redemption and event fan-out to shared infrastructure.

For optional system alerts, generate a stable VAPID pair once with
`npx web-push generate-vapid-keys`. Set these **backend-only** Render
environment variables and redeploy:

- `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` (base64url, no padding)
- `VAPID_SUBJECT` (a monitored contact such as `mailto:ops@example.com`)

Keep the private key out of Expo and Git. Without all three values the push
button stays hidden and WebSocket sync still works. Hibernate creates
`browser_subscriptions` with the project's existing schema update setting.
Subscriptions include sensitive capability URLs and should stay out of logs.
Serve the Expo export at the HTTPS origin root with `/notify-sw.js` as
JavaScript. The backend allows localhost and HTTPS Expo Hosting origins.
Custom domains must be added to both CORS and socket origin settings.

1. Sign in on web and on a second device. On iOS 16.4+ launch from the Home Screen.
2. Click **Enable browser notifications** and allow alerts. Each browser
   now has a separate device ID. Older shared "unknown" entries can remain.
3. Sync a new message from the second device. Verify the open inbox updates.
   Opted-in browsers receive a generic system alert per new batch
   when no connected tab on that device is visible. The alert contains no SMS or notification text.
4. Close the tab, send another message, then click the alert to reopen the inbox.
5. Disable push in Devices, disable the local subscription, or sign out.
   Check that new messages no longer alert that browser. Reconnect after a
   network interruption to verify catch-up. Browser permissions, OS settings
   and push-provider reachability affect delivery.
