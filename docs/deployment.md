# Deploying the VikasAI front end

This is a static single-page app. It has no server code and no secrets of its own: it
talks to the VikasAI backend (FastAPI) over HTTPS. To deploy it, you build static files,
put them behind a web server that sets the security headers below, and configure the
backend to accept the app's origin.

Written for whoever runs the hosting (T-703). The rules behind it are in
`specs/architecture.md` §6–7 and decision FD-4 in `specs/decisions.md`.

## 1. Build

Requirements: Node.js 24 and npm (the versions are pinned in `app/package.json`).

```
cd app
npm ci
npm run build
```

The files to serve are in `app/dist/vikasai-frontend/browser/`. The production build never
contains the mocked API, its fixtures or test users; only `npm start` and `npm run e2e`
use them.

## 2. Configure the backend address

There is one setting: `apiBaseUrl` in `app/src/environments/environment.ts` (the
production build). Change it and build again.

| Hosting | `apiBaseUrl` | `connect-src` in the CSP |
|---|---|---|
| The web server proxies `/api/` to the backend on the same origin (recommended) | `''` (the default) | `'self'` |
| The API has its own origin, for example `https://api.example.org` | `'https://api.example.org'` | `'self' https://api.example.org` |

## 3. Hosting requirements

- **HTTPS everywhere.** The sign-in cookie is `Secure`.
- **Same site.** The refresh token is an `httpOnly`, `Secure`, `SameSite=Strict` cookie set
  by the backend for `/api/v1/auth` (FD-4). The app and the API must be on the same site,
  for example `app.example.org` and `api.example.org`, or the same origin with a proxy.
- **Unknown paths serve `index.html`** (the app has its own routes, such as
  `/campaigns/…` and `/weather/alerts/…`). Paths under `/api/` must never fall back to
  `index.html`.
- **Caching:** `index.html` must not be cached (`Cache-Control: no-store`), because it
  carries a new nonce on every response. The other files have content hashes in their
  names and can be cached for a year (`Cache-Control: public, max-age=31536000, immutable`).

## 4. Security headers

Send these on the `index.html` response (every app path):

```
Content-Security-Policy: default-src 'self'; script-src <copied from the build, see 4.2>;
  style-src 'self' 'nonce-<NONCE>'; font-src 'self'; img-src 'self' data: https:;
  media-src https:; connect-src 'self'; object-src 'none'; base-uri 'self';
  form-action 'self'; frame-ancestors 'none'
X-Content-Type-Options: nosniff
Referrer-Policy: same-origin
Strict-Transport-Security: max-age=31536000
Cache-Control: no-store
```

(The policy is one line; it is wrapped here to read it.)

What each part is for:

- `default-src 'self'`, `font-src 'self'`: the app loads its code and its fonts,
  including the Gujarati font, only from its own origin. There are no third-party
  scripts, fonts or analytics.
- `img-src … https:` and `media-src https:`: a template's header image or video is
  shown only after the user presses "Show preview" (FE-FND-21, FE-TPL-12); the app never
  loads other addresses on its own. Without these, the preview cannot load.
- `connect-src`: where the app may send API calls (see section 2).
- `frame-ancestors 'none'`: the app cannot be framed by another site.

### 4.1 The style nonce

Angular and Angular Material add `<style>` elements while the app runs, and the build
inlines its critical CSS. They are allowed by a nonce, not by `'unsafe-inline'`:

1. The built `index.html` contains the placeholder `__CSP_NONCE__` (on `<app-root>`, the
   inlined `<style>` and the stylesheet links).
2. For **every** response of `index.html`, the server makes a new random value
   (at least 128 bits, base64 or hex), replaces **every** `__CSP_NONCE__` with it, and puts
   the same value in the header: `style-src 'self' 'nonce-<value>'`.

### 4.2 The script hashes

The production build uses Angular's `autoCsp`: it writes a
`<meta http-equiv="Content-Security-Policy">` into `index.html` whose `script-src` lists
hashes of the two small inline scripts that load the app. Browsers enforce both that meta
policy and the header. Because the header's `default-src 'self'` would otherwise also
apply to scripts and block those inline scripts, the header must carry the **same**
`script-src`. Copy it from the built `index.html` after every build (the hashes change
when the build changes), for example:

```
node -e "const h=require('fs').readFileSync('dist/vikasai-frontend/browser/index.html','utf8');console.log(/script-src ([^;\"]+)/.exec(h)[1])"
```

The copied value contains `https:` and `'unsafe-inline'` as fallbacks for old browsers.
Current browsers ignore them because hashes and `'strict-dynamic'` are present. Firefox
says so in the console ("Ignoring 'unsafe-inline' within script-src …"), which is
expected.

### 4.3 Example: nginx

```nginx
server {
    listen 443 ssl;
    server_name app.example.org;
    root /srv/vikasai-frontend/browser;

    # The backend on the same origin (apiBaseUrl ''). `^~` keeps every /api/ path here,
    # even one that ends like a static file (.png, .js, ...), which the regex below would
    # otherwise take.
    location ^~ /api/ {
        proxy_pass http://backend:8000;
        proxy_set_header Host $host;                      # must be in ALLOWED_HOSTS (section 5)
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto https;
        # nginx refuses bodies over 1 MB by default; contact imports may be up to the
        # backend's MAX_IMPORT_BYTES (10 MB by default). Keep this at least that large.
        client_max_body_size 10m;
    }

    # Files with content hashes in their names.
    location ~* \.(js|css|woff2?|svg|ico|png)$ {
        add_header Cache-Control "public, max-age=31536000, immutable";
        try_files $uri =404;
    }

    # The app: every other path is index.html, with a new nonce per response.
    location / {
        try_files $uri /index.html;
        sub_filter_once off;
        sub_filter_types text/html;
        sub_filter '__CSP_NONCE__' $request_id;   # 128 random bits per request
        include /etc/nginx/vikasai-script-src.conf;  # set $vikasai_script_src "<copied value>";
        add_header Content-Security-Policy "default-src 'self'; script-src $vikasai_script_src; style-src 'self' 'nonce-$request_id'; font-src 'self'; img-src 'self' data: https:; media-src https:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'" always;
        add_header X-Content-Type-Options nosniff always;
        add_header Referrer-Policy same-origin always;
        add_header Strict-Transport-Security "max-age=31536000" always;
        add_header Cache-Control no-store always;
    }
}
```

`/etc/nginx/vikasai-script-src.conf` is written at deploy time from the value in 4.2, for
example `set $vikasai_script_src "'strict-dynamic' 'sha256-…' 'sha256-…' https: 'unsafe-inline'";`.
nginx's `sub_filter` needs the `ngx_http_sub_module` (included in the standard packages).
Any other server works the same way: replace the placeholder per response, and send the
matching header.

## 5. Backend configuration (not part of this app)

For each environment, the backend operator sets (names as in the backend's
`docs/operations.md`):

- **`CORS_ALLOWED_ORIGINS`:** the app's exact origin, for example
  `https://app.example.org` (scheme, host and port; no path, no trailing slash, no
  wildcard). Needed **also when `/api/` is proxied on the app's own origin**: the backend
  accepts refresh and sign-out only from an origin in this list (it checks the `Origin`
  header, which browsers send on these calls), and answers `403` otherwise. Without it a
  reload or a new tab signs the user out, and Sign out fails.
- **`ALLOWED_HOSTS`:** the host names the backend answers to (comma-separated; required in
  production, any other `Host` gets `400`). With the proxy of section 4.3, which forwards
  the original `Host`, this is the **app's** host, for example `app.example.org`. With
  the API on its own origin, it is the API's host, for example `api.example.org`.
- **`FORWARDED_ALLOW_IPS`:** the address the proxy connects from, so per-address limits
  (such as sign-in attempts) see each user's address rather than the proxy's. The proxy
  forwards `X-Forwarded-For` and `X-Forwarded-Proto`, and passes `Origin`, `Cookie` and
  `Set-Cookie` unchanged (nginx does by default).
- **Upload limits:** the proxy's request-size limit must be at least the backend's
  `MAX_IMPORT_BYTES` (10 MB by default), or larger CSV uploads (contact imports, campaign
  recipients) are refused by the proxy before they reach the backend. Raise both together.
- **The refresh cookie** (B-5): `httpOnly`, `Secure`, `SameSite=Strict`, path
  `/api/v1/auth`. For local development only (`npm run start:backend`), `Secure` is off.
- **The test-send list** and the WhatsApp provider settings are backend settings; the app
  holds no credentials.

| Environment | `CORS_ALLOWED_ORIGINS` includes | `ALLOWED_HOSTS` |
|---|---|---|
| Local development with a local backend | `http://localhost:4200` (in the backend's development default) | not needed (any host outside production) |
| Staging | the staging app origin | the host the proxy forwards (see above) |
| Production | the production app origin | the host the proxy forwards (see above) |

## 6. After deploying: checks

1. Open the app: the sign-in page appears; the browser console shows no "Refused to …"
   (Content Security Policy) error.
2. Sign in, reload the page and open the app in a new tab: both stay signed in.
3. In the browser's developer tools, *Application → Storage*: no token in local storage,
   session storage, IndexedDB or any cookie a script can read (the refresh cookie is
   `HttpOnly`).
4. Open a template with an image header and press "Show preview": the image loads.
5. Sign out: the sign-in page appears and Back does not show any app page.

## 7. Security review summary (T-703)

| Check | Result |
|---|---|
| Tokens (FD-4) | The access token is held in memory only (`core/access-token.ts`). The refresh token is the backend's `httpOnly` cookie; credentials are sent only with login, refresh and logout (`api/interceptors/auth-urls.ts`). Nothing token-related is written to browser storage. |
| Browser storage | The app code never uses `localStorage`, `sessionStorage`, IndexedDB or `document.cookie`, and the production bundles contain none of the first three. The bundles contain one `document.cookie` read, in Angular's built-in XSRF support (on by default with `provideHttpClient`): on write requests to the app's own origin it looks for an `XSRF-TOKEN` cookie, which this backend never sets, so nothing is read or sent (the refresh cookie is `HttpOnly` and cannot be read). Unsaved input kept across a session end is in memory only. |
| Console | The only console output is the error handler and the start-up failure message, both passed through the redactor (`core/privacy.ts`). The end-to-end journeys fail on console errors and on any phone number, token or message parameter in the console, URLs or storage (`e2e/support/privacy.ts`). |
| Mocked API | Only in the development and e2e builds; not in `npm run build` (checked in the built files). |
| CSP | `autoCsp` for scripts and a per-response nonce for styles. The production build was served with the headers in section 4 and loaded with no CSP violation in Chromium and Firefox, styles and fonts applied. |
| HTML injection | Angular sanitises bound values; `bypassSecurityTrust*` is forbidden by a lint rule; template bodies are rendered as text. |
