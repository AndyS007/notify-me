# Welcome to your Expo app 👋

This is an [Expo](https://expo.dev) project created with [`create-expo-app`](https://www.npmjs.com/package/create-expo-app).

## Get started

1. Install dependencies

   ```bash
   npm install
   ```

2. Start the app

   ```bash
   npx expo start
   ```

In the output, you'll find options to open the app in a

- [development build](https://docs.expo.dev/develop/development-builds/introduction/)
- [Android emulator](https://docs.expo.dev/workflow/android-studio-emulator/)
- [iOS simulator](https://docs.expo.dev/workflow/ios-simulator/)
- [Expo Go](https://expo.dev/go), a limited sandbox for trying out app development with Expo

You can start developing by editing the files inside the **app** directory. This project uses [file-based routing](https://docs.expo.dev/router/introduction).

## Get a fresh project

When you're ready, run:

```bash
npm run reset-project
```

This command will move the starter code to the **app-example** directory and create a blank **app** directory where you can start developing.

## Learn more

To learn more about developing your project with Expo, look at the following resources:

- [Expo documentation](https://docs.expo.dev/): Learn fundamentals, or go into advanced topics with our [guides](https://docs.expo.dev/guides).
- [Learn Expo tutorial](https://docs.expo.dev/tutorial/introduction/): Follow a step-by-step tutorial where you'll create a project that runs on Android, iOS, and the web.

## Join the community

Join our community of developers creating universal apps.

- [Expo on GitHub](https://github.com/expo/expo): View our open source platform and contribute.
- [Discord community](https://chat.expo.dev): Chat with Expo users and ask questions.

## Production releases

GitHub Actions runs `Deploy mobile and web to production` on mobile changes
merged into `main` (or manually via Actions → Run workflow on `main`).
Configure the repository Actions secret `EXPO_TOKEN` with an Expo access token
that can build, update, submit and deploy this project.

- Android and iOS: calculate the platform's production fingerprint and look for
  a successful production build with the matching runtime and channel.
  If one exists, publish an OTA update to the production branch for that
  platform. Otherwise, start an EAS production build; iOS is automatically
  submitted to App Store Connect, and Android is not submitted to Play Store.
  Native builds use `--no-wait`: Actions succeeds when Expo accepts the build
  request (and schedules iOS auto-submit), not when compilation or submission
  finishes. Check the build and submission results on the Expo dashboard.
- Web: export with Expo's production environment, then deploy to EAS Hosting.

Build and submission credentials stay in Expo; production environment variables
for updates and web exports are loaded from Expo. Variables marked Secret in
Expo are not available to local bundling on GitHub Actions; if a bundling step
requires such a secret (for example, Sentry source-map upload), configure it
separately in GitHub Actions.

This replaces the old Expo Workflows, not the Expo Build/Update/Submit/Hosting
services. Their own service quotas still apply.
