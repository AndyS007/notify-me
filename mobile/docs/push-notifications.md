# Push Notifications

## Shared device delivery

1. Each client registers via `POST /devices/register`. Native clients attach
   an Expo token. A browser registers its persistent ID and optionally adds
   `webPush` credentials on the same device after the user grants permission.
2. A source device uploads captured rows to `POST /sync/notifications`.
   New non-deleted rows become a batch of messages with a shared title,
   body, notification ID, package name, timestamp and revision.
3. After commit, `NotificationFanOut` reads the user's active, push-enabled
   devices once and excludes each message's source. The `DeviceDelivery`
   implementations route the result to Expo or the browser.
4. Mobile uses Expo's batch API. Web sends message content to one visible,
   notification-capable tab and asks the service worker registration to display
   an OS-level notification. Only successfully shown messages are acknowledged;
   unacknowledged messages, including hidden/closed-tab delivery, use encrypted
   Web Push. Other visible tabs receive a refresh signal. The existing `pullSync()`
   still keeps local history current. Muting a device stops alerts without
   preventing manual sync or catch-up on focus.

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
redeems it in the first WebSocket frame at `/browser/socket`. A visible tab
requests OS/system notifications through the service worker registration,
independently of the HTTP pull. The socket acknowledges each successful display
so Web Push can retry only unacknowledged messages after a bounded two-second
wait shared across browser devices. Both paths use the same notification ID tag
and disable renotification to reduce duplicate alerts if an acknowledgement
is lost. Reconnect and focus also trigger catch-up from the revision cursor.
Tickets and sockets live on one backend instance. Before scaling horizontally,
move ticket redemption and event fan-out to shared infrastructure.

For background and closed-tab alerts, generate a stable VAPID pair once with
`npx web-push generate-vapid-keys`. Set these **backend-only** Render
environment variables and redeploy:

- `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` (base64url, no padding)
- `VAPID_SUBJECT` (a monitored contact such as `mailto:ops@example.com`)

Keep the private key out of Expo and Git. Without all three values,
WebSocket system notifications and sync still work in a visible tab when
browser permission is granted, but background Web Push is unavailable. Hibernate adds
`web_push_endpoint` (unique), `web_push_p256dh` and `web_push_auth` to
`devices` using the project's schema update setting.
Subscriptions include sensitive capability URLs and should stay out of logs.
Serve the Expo export at the HTTPS origin root with `/notify-sw.js` as
JavaScript. The backend allows localhost and HTTPS Expo Hosting origins.
Custom domains must be added to both CORS and socket origin settings.

1. Sign in on web and on a second device. On iOS 16.4+ launch from the Home Screen.
2. On the first trusted click after the signed-in browser notification
   wrapper is ready, allow the browser's native permission prompt. Browsers
   require user activation (iOS/iPadOS requires a Home Screen web app);
   automatic prompts on page load are not guaranteed. Devices offers
   **Enable browser notifications** or retry if necessary. No Home banner.
3. Sync a new benign message from the second device. Verify the open inbox
   updates and one OS notification appears even when two tabs are visible.
   Switch to another tab and send a new message. Hide both tabs and verify
   the encrypted Web Push fallback. System alerts can expose message contents,
   including SMS codes, on the lock screen. Very long push previews are shortened.
4. Close the tab, send another message, then click the alert to reopen the inbox.
5. Disable push in Devices. Check that both types of alerts stop. Re-enable it
   and disable local browser notifications in Devices. Manual sync should
   still work, but both socket system alerts and Web Push should stop.
   Sign out and verify that push delivery stops. Reconnect after a
   network interruption to verify catch-up. Browser permissions, OS settings
   and push-provider reachability affect delivery.

## Android notification capture

Our local Expo module replaces the third-party system notification listener.
The listener has a new component name. Users upgrading from the third-party
listener may need to grant notification access again in Android Settings.
After a reboot and unlock or an app update, a private receiver requests a
rebind if access is granted and the listener is disconnected. Android may
delay or block recovery. System permission and
the live listener connection are separate: the Notifications screen rechecks
both on returning to the foreground, and a connected listener is confirmed by
Android's callback. Disconnect triggers a delayed, permission-aware rebind;
the app also offers a reconnect button. If Android refuses to reconnect,
try revoking and regranting notification access in system settings.

A fresh Android native build is required (not just an EAS Update). Before
shipping, test a signed in-place upgrade with notification access already
granted. Regrant if prompted. Reboot, unlock without opening Notify Me,
and send a harmless notification from an enabled app. Check foreground,
background, cold-start capture, disabling/re-enabling notification access, and
returning from Settings. Verify that disabling an app or pausing capture still
prevents SQLite writes, notification logs, and forwarding. Android force-stop
and OEM background restrictions can still prevent delivery. For diagnostics,
filter Logcat for `NotifyMeListener` to see connection/rebind/dispatch events
without notification contents or originating app IDs.
