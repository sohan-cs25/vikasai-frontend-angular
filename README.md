# VikasAI front end

The web app that SEWA's central staff use to send WhatsApp **campaigns**, manage
automatic **notifications**, look after **contacts, audiences and templates**, and
review and send **weather alerts**. It runs in a desktop browser and is built with
Angular and Angular Material.

The app is a static single-page app. All data and every rule (permissions, state
changes, validation) live in the separate **VikasAI backend** (FastAPI). This app talks
to it only through the HTTP contract in [`contract/openapi.yaml`](contract/openapi.yaml).

Staff sign in with one of three roles: `administrator`, `operator` or the read-only
`viewer`. What each person can see and do comes from the permission codes the backend
returns, not from the role name.

## Contents

- [Quick start](#quick-start)
- [Running against a local backend](#running-against-a-local-backend)
- [Commands](#commands)
- [Project layout](#project-layout)
- [How the app works](#how-the-app-works)
- [Rules every change must follow](#rules-every-change-must-follow)
- [Contributing](#contributing)
- [Deployment](#deployment)

## Quick start

You need **Node.js 24** (22.22.3 or later also works; see `app/.nvmrc`) and npm, which
comes with Node. Git, Node and every command here work the same on Windows, macOS and
Linux.

```bash
git clone <this repository's URL>
cd vikasai-frontend-angular/app
npm ci          # install the exact versions in package-lock.json
npm start       # http://localhost:4200
```

`npm start` runs the app against a **mocked API** in the browser (MSW), so you do not
need the backend. Sign in with the test account:

| Email | Password | Access |
|---|---|---|
| `test.user01@example.test` | `fake-password-01` | Administrator (every permission) |

The mocked API, its sample data and this test account exist only in development and
test builds; the production build never contains them.

To run the end-to-end tests, also install Playwright's browsers once:

```bash
npx playwright install chromium firefox
```

## Running against a local backend

1. Start the VikasAI backend on your own machine at `http://localhost:8000` (see the
   backend repository's README). Its `CORS_ALLOWED_ORIGINS` setting must include
   `http://localhost:4200`.
2. In `app/`, run:

   ```bash
   npm run start:backend
   ```

3. Sign in with a user that exists in your local backend.

Only point the app at a backend running on your own machine, never at a shared or
production one.

## Commands

Run these from the `app/` folder.

| Command | What it does |
|---|---|
| `npm start` | Development server with the mocked API, on http://localhost:4200 |
| `npm run start:backend` | Development server using a backend at http://localhost:8000 |
| `npm run build` | Production build into `dist/vikasai-frontend/browser/` |
| `npm test` | Unit and component tests (Vitest, through `ng test`) |
| `npm run e2e` | End-to-end tests in Chromium and Firefox (Playwright, with the mocked API) |
| `npm run lint` | ESLint |
| `npm run format` / `npm run format:check` | Format the code with Prettier / check it |
| `npm run typecheck` | TypeScript check |
| `npm run api:generate` | Regenerate the API client from `contract/openapi.yaml` |
| `npm run api:check` | Fail if the generated API client is out of date with the contract |

**Before you open a pull request**, run all the checks and make sure they pass:

```bash
npm run api:check && npm run lint && npm run format:check && npm run typecheck && npm test && npm run e2e && npm run build
```

## Project layout

```
contract/openapi.yaml     The backend's API contract (copied from the backend; never edit by hand)
docs/deployment.md        How to build, host and secure the app
app/
  src/app/
    api/generated/        API client generated from the contract (never edit by hand)
    api/interceptors/     Sign-in token, error handling and other request plumbing
    core/                 Shared services: session, permissions, errors, formatting, privacy
    ui/                   Shared components: app shell, tables, dialogs, in-app help
    ui/help/guides/       Text of the in-app how-to guides, one file per area
    features/             One folder per area: campaigns, notifications, contacts,
                          templates, weather, admin, foundation (sign-in, account), help
  src/environments/       Backend address for each build (mocked, local backend, production)
  testing/                Mocked API (MSW handlers), fixtures and test helpers
  e2e/                    End-to-end tests (Playwright)
```

## How the app works

- **API calls** go only through the generated client in `src/app/api/generated/`. When
  the backend's contract changes, copy the new `openapi.yaml` from the backend
  repository into `contract/`, run `npm run api:generate`, and fix whatever no longer
  compiles.
- **Errors** from the backend all use one error format and are turned into messages in
  one place (`core/api-error.ts`, `core/error-messages.ts`). Use these instead of
  handling HTTP errors screen by screen.
- **Permissions:** each screen and button is shown or hidden by permission code (the
  `*appCan` directive in `core/can.directive.ts`, and `core/permission.guard.ts`). The
  backend still decides; the app must handle a refusal (403) gracefully.
- **Sending:** every action that sends or launches something sends an
  `Idempotency-Key` header and disables its button while the request runs, so a
  double click can never send twice (`core/idempotency.service.ts`,
  `api/interceptors/idempotency.interceptor.ts`).
- **In-app help:** the **? Help** button at the top of each page opens the how-to guides
  for that page, and the Help page in the menu lists them all. The guides are in
  `src/app/ui/help/guides/`; a test checks that every guide's links and screens exist.
- **Languages:** the interface is in English. Message content (templates, contact
  names) may be in Gujarati, so the app loads Noto Sans and Noto Sans Gujarati.

## Rules every change must follow

These protect the people we message and the staff using the app.

1. **Never unmask phone numbers.** Show them exactly as the API returns them.
2. **Never store or log personal data or secrets:** no full phone numbers, tokens,
   passwords or message contents in `localStorage`, analytics or `console` output.
3. **No double sends.** Anything that sends or launches uses an idempotency key and a
   disabled-while-running button (see above).
4. **Gate by permission code, never by role name.**
5. **No fake data in the running app.** Sample data belongs only in `testing/`.
6. **No real WhatsApp, 360dialog or Meta calls, credentials or phone numbers** in code,
   tests or fixtures. Tests use the mocked API and `example.test` addresses.
7. **Don't edit `contract/openapi.yaml` or `api/generated/` by hand.** If a screen needs
   something the backend doesn't offer, raise it with the backend team first.
8. **Keep the help guides true.** If you change a screen's labels, steps or permissions,
   update its guides in `src/app/ui/help/guides/` in the same change.
9. **Ask before adding a dependency.**

## Contributing

1. **Start from an up-to-date `main`** and create a branch:

   ```bash
   git checkout main && git pull
   git checkout -b feature/<short-description>
   ```

2. **Write tests with the change.** Unit and component tests sit next to the code as
   `*.spec.ts`; end-to-end tests go in `e2e/`. New API endpoints need a mocked handler in
   `testing/msw/handlers/`. Cover the empty, loading, error and "no permission" states
   of any screen you add.
3. **Check accessibility:** every control needs a label and must work with the
   keyboard. `e2e/accessibility.spec.ts` scans the main screens with axe.
4. **Run all the checks** (see [Commands](#commands)) and fix failures properly; never
   skip or loosen a test to make it pass.
5. **Commit** in small steps with clear messages. If the work belongs to a planned task,
   start the message with its ID, for example `T-908: admin guides`.
6. **Push and open a pull request** into `main`. Describe what changed, how you tested
   it, and add screenshots for visual changes. Ask a colleague to review it before it
   is merged.

The project is planned spec-first: requirements, decisions and the task list are kept
by the project owner outside this repository. Ask the owner for the relevant spec
before starting a larger piece of work, and ask rather than guess when the expected
behavior is unclear.

## Deployment

See [`docs/deployment.md`](docs/deployment.md) for the production build, hosting
requirements, security headers (with an nginx example) and the backend settings the app
needs.
