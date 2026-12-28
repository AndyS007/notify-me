# Repository Guidelines

## Project Structure

Run commands from `mobile/`, the Expo app in the Notify Me repository.
Expo Router maps files in `app/` to routes. Keep route files thin and put
screen implementations in `src/screens/`. Share UI through `src/components/`,
hooks through `src/hooks/`, and theme definitions through `src/theme/`.

Use `src/services/` for background notification and SMS handling. The Android
headless task is registered in `index.js`. API clients and generated types live
in `src/api/`. SQLite schemas live in `src/db/`, migrations in `drizzle/`,
and images in `assets/images/`.

## Development and Builds

Use Node.js 22.22.1 and Yarn Classic. Run `yarn install --frozen-lockfile`
to reproduce the locked dependencies. Copy `.env.example` to `.env.local`
and configure the API URL and Clerk publishable key. Keep `SENTRY_AUTH_TOKEN`
private. Never put secrets in `EXPO_PUBLIC_*` variables.

- `yarn android` or `yarn ios` builds and launches a local development client.
- `yarn start` starts Metro for an installed development client.
- `yarn android:release` and `yarn ios:release` run local release builds.
- `yarn db:generate` generates migrations after changes to `src/db/schema.ts`.
- `yarn api:types` refreshes `src/api/schema.d.ts` from the backend running
  on port 8080.

Keep native configuration in `app.json` and `plugins/`. Running
`yarn prebuild:clean` replaces the generated Android and iOS projects.

## Coding Style

Use strict TypeScript. Name components in PascalCase and hooks in kebab-case
with a `use-` prefix, such as `use-app-settings.ts`. Prettier uses two spaces,
double quotes, semicolons, trailing commas, and an 80-column target.
The pre-commit hook runs lint-staged on mobile files.

## Testing

Run `yarn lint` and `yarn tsc --noEmit` before opening a pull request.
The mobile app has no automated test script or coverage threshold.
Smoke-test affected flows on each supported platform. For Android listener
changes, verify permission denial, background capture, and persistence after
reopening the app.

## Commits and Pull Requests

Follow the scoped commit style in recent history, such as
`feat(mobile): add notification filters`. Keep commits focused.
Describe the user-visible change, link related issues, and list the platforms
and checks you ran. Include screenshots for UI changes and flag migrations
or changes that require a fresh native build.
