# Django Boilerplate

A starter Django project with a custom auth flow (login, registration with
email confirmation, forgot/reset password, profile), a Jazzmin-themed admin,
a basic dashboard app, and Tailwind CSS compiled locally (no CDN).

[![python-version](https://img.shields.io/badge/Python-3.12-blue)](https://www.python.org/)
[![django-version](https://img.shields.io/badge/Django-5.2-green)](https://www.djangoproject.com/)

## Features

- Custom auth app (`customauth`): login, logout, registration with email
  confirmation, forgot/reset password, user profile
- Basic dashboard app (`dashboard`)
- Django admin themed with [django-jazzmin](https://github.com/farridav/django-jazzmin)
- `django-extensions` for extra management commands (e.g. `runserver_plus`)
- Django REST Framework installed and ready to wire up
- Tailwind CSS v4, compiled locally via the Tailwind CLI (no CDN script)
- One-command interactive setup (`npm run setup`) and a single dev command
  (`npm run dev`) that runs Django and Tailwind together

## Quick Setup

Requires [Python](https://www.python.org/) 3.10+ (3.12 recommended) and
[Node.js](https://nodejs.org/) 22+. After cloning, run:

```bash
npm run setup
npm run dev
```

Then open <http://127.0.0.1:8000/>.

`npm run setup` walks through the whole project setup in the terminal:

```text
┌  Let's get you set up
│
◆  Checking tools                                       1/8 ━━──────────
│  ✔ Node.js                                                    v24.18.0
│  ✔ Python  system                                              v3.12.7
│
◆  Virtual environment                                  2/8 ━━━─────────
│  ✔ Creating venv/                                                 5.4s
│
◆  Python packages                                      3/8 ━━━━━───────
│  ✔ Installing requirements.txt                                   25.0s
│
◆  Local settings & logs                                4/8 ━━━━━━──────
│  ◇ What is your site called? · My App
│  ◇ Which OS are you on? · Windows
│  Windows · Command Prompt
│  $ copy examples\local_settings.example Django_Boilerplate_TailwindCSS\local_settings.py
│  ✔ Created local_settings.py  SITE_NAME = My App
│  $ mkdir logs
│  ✔ Created logs/  debug.log and warnings.log are written here
│
◆  Project name                                         5/8 ━━━━━━━━────
│  ◇ Rename the project folder Django_Boilerplate_TailwindCSS/ to match your site? · Yes
│  ◇ New project name? (letters, digits, underscores) · my_app
│  $ python manage.py renameproject Django_Boilerplate_TailwindCSS my_app
│  ✔ Renaming Django_Boilerplate_TailwindCSS/ → my_app/             0.9s
│
◆  Tailwind CSS                                         6/8 ━━━━━━━━━───
│  ✔ Installing npm packages                                       14.4s
│  ✔ Building static/css/tailwind.css                               0.5s
│
◆  Database                                             7/8 ━━━━━━━━━━━─
│  ✔ Applying migrations                                            1.2s
│
◆  Admin account                                        8/8 ━━━━━━━━━━━━
│  ◇ Create a superuser now? · Yes
│
└  ✔ Ready in 55.2s
```

| Step | What it does |
| --- | --- |
| Checking tools | Finds Node.js and Python 3.10+ (`py -3`, `python` or `python3`) |
| Virtual environment | Creates `venv/` unless `venv/`, `.venv/` or `env/` already exists |
| Python packages | Upgrades pip and installs `requirements.txt` into the venv |
| Local settings & logs | Asks for a site name and your OS (macOS / Linux / Windows, auto-detected), shows that OS's commands, then creates `local_settings.py` from `examples/local_settings.example` and the `logs/` directory (each skipped if it already exists) |
| Project name | Offers to rename the project folder `Django_Boilerplate_TailwindCSS/` to match your site name (e.g. `My App` → `my_app`) with `renameproject`. Hyphens and spaces become underscores. The name is validated first (see below). Skipped once renamed |
| Tailwind CSS | Runs `npm install` and builds `static/css/tailwind.css` |
| Database | Runs `migrate` |
| Admin account | Offers to run `createsuperuser` (skipped if a superuser exists) |

It's safe to re-run: finished steps are skipped or finish instantly. If a
step fails, the end of its output is shown with a hint on how to fix it.

| Option | Effect |
| --- | --- |
| `npm run setup -- --yes` (or `-y`) | Accept all defaults, never prompt (good for CI) |
| `npm run setup -- --no-superuser` | Skip the superuser step |
| `npm run setup -- --rename my_app` | Rename the project folder to `my_app` without asking |

Email settings in `local_settings.py` are placeholders — registration and
password reset emails won't send until you fill them in.

**Site name vs. project name:** the *site name* (`SITE_NAME`) is the display
name shown in page titles, the navbar and emails — it can be anything, like
`termora-remote`. The *project name* is the Python package folder Django
imports (`<name>.settings`, `<name>.urls`), so it must be a valid identifier,
like `termora_remote`.

Before renaming, the new folder name must pass 7 checks. Both
`npm run setup` and `manage.py renameproject` enforce them:

| Check | Rejects, for example |
| --- | --- |
| 2–50 characters | `x` |
| Only letters, digits and underscores | `termora-remote`, `my app`, `my.app` |
| Doesn't start with a digit or `__` | `2fast`, `__init_x` |
| Not a Windows device name | `con`, `nul`, `com1`, `lpt1` |
| Not a reserved project folder | `venv`, `static`, `logs`, `templates`, `customauth` |
| No file or folder with that name exists (any letter case) | `Customauth`, `Static` |
| Not a Python keyword or installed module | `class`, `django`, `test` |

If a name fails, setup shows a ✔/✖ checklist for every rule and offers a
corrected name that passes, such as `nul` → `nul_app` or `my-app` → `my_app`:

```text
│  ✖ "con" can't be used as the folder name (1 of 7 checks failed)
│    ✔ 2–50 characters
│    ✔ Only letters, digits and underscores (no hyphens, spaces or dots)
│    ✔ Doesn't start with a digit or a double underscore
│    ✖ Not a Windows device name (CON, NUL, COM1, …)
│    ✔ Not a reserved project folder (venv, static, logs, …)
│    ✔ No file or folder with that name exists here
│    ✔ Not a Python keyword or installed module (django, test, …)
```

### npm scripts

| Command | Description |
| --- | --- |
| `npm run setup` | Interactive one-command project setup |
| `npm run dev` | Django dev server + Tailwind watcher in one terminal |
| `npm run build:css` | One-off minified Tailwind build |
| `npm run watch:css` | Rebuild Tailwind on every save |
| `npm test` | Tests for the npm scripts (Django's own tests: `python manage.py test`) |

The scripts live in [`scripts/`](scripts/) and only depend on Node.js itself
(plus `concurrently` for `npm run dev`).

## Development Setup (manual)

1. Create a repository from this template or clone it

   ```bash
   git clone git@github.com:CodeOnTechnologys/Django_Boilerplate_TailwindCSS.git
   ```
2. Create and activate a virtual environment

   ```bash
   python -m venv venv
   source venv/bin/activate        # macOS / Linux
   venv\Scripts\activate           # Windows
   ```
3. Install Python dependencies

   ```bash
   pip install -r requirements.txt
   ```
4. Create your local settings from the example

   ```bash
   # macOS / Linux
   cp examples/local_settings.example Django_Boilerplate_TailwindCSS/local_settings.py
   ```

   ```bat
   :: Windows
   copy examples\local_settings.example Django_Boilerplate_TailwindCSS\local_settings.py
   ```

   `SECRET_KEY` generates itself automatically on first run — nothing to
   do there. Edit `local_settings.py` to set `SITE_NAME` (used in page
   titles and emails), `ALLOWED_HOSTS`, your database, and email (Gmail
   SMTP) settings — registration and password reset emails won't send
   until email is configured. The `logs/` directory is created
   automatically on first run.
5. (Optional) Rename the project from `Django_Boilerplate_TailwindCSS` to your own name

   ```bash
   python manage.py renameproject Django_Boilerplate_TailwindCSS <your_project_name>
   ```

   The new name must be a valid Python package name (letters, digits and
   underscores, e.g. `termora_remote` rather than `termora-remote`). The
   command updates `manage.py` and every `.py` file in the package, then
   renames the folder. It refuses names that already exist.
6. Apply migrations

   ```bash
   python manage.py migrate
   ```
7. Create a superuser

   ```bash
   python manage.py createsuperuser
   ```

## Tailwind CSS Setup

Tailwind is compiled locally with the Tailwind CLI via npm — not loaded from
a CDN. Requires [Node.js](https://nodejs.org/) and npm.

1. Install frontend dependencies
   ```bash
   npm install
   ```
2. Build Tailwind once (minified), or watch for changes:
   ```bash
   npm run build:css   # one-off minified build
   npm run watch:css   # rebuilds on every save
   ```

Tailwind's source lives at `static_src/input.css` and compiles to
`static/css/tailwind.css`. Static assets in general (images, fonts, the
compiled CSS) live under `static/` — that directory is tracked in git
(except the generated CSS file itself). `staticfiles/` is the separate
`STATIC_ROOT` that `collectstatic` writes to for production; it's fully
generated and gitignored — never add files there by hand.

## Running the Project

Run Django and the Tailwind watcher together in one terminal:

```bash
npm run dev
```

Before starting anything it checks your setup: it finds Python, makes sure
Django, django-extensions and the Tailwind CLI are installed, and checks that
the port is free. If something is missing, it tells you what and how to fix it.

Then it shows a startup panel and streams both processes with timestamped,
labelled output. Pressing Ctrl+C stops both. If one of them stops, the other
is stopped too and you get an explanation.

```text
  ╭─ ◆ Django Boilerplate ───────────────────────────── Developer Studio ─╮
  │                                                                       │
  │  →  Local     http://127.0.0.1:8000/                                  │
  │  →  Network   use npm run dev -- 0.0.0.0:8000 to expose               │
  │  →  Admin     http://127.0.0.1:8000/management/                       │
  │                                                                       │
  │  ◇  Python    3.12.7 · venv                                           │
  │  ◇  Django    5.2.20 · runserver_plus · auto-reload                   │
  │  ◇  Tailwind  v4.3.5 · static_src/input.css → static/css/tailwind.css │
  │                                                                       │
  ╰─ press Ctrl+C to stop ───────────────────────────────── node 24.18.0 ─╯

10:41:56  ● css  ✔ CSS built in 81ms
10:41:56  ● web  ✔ System checks passed
10:41:56  ● web  ✔ Django 5.2.20 serving at http://127.0.0.1:8000/
10:41:57  ● dev  ✔ Ready in 1.2s  →  http://127.0.0.1:8000/
10:41:57  ● web  GET     200   / ×4
10:41:57  ● web  GET     404   /nope
10:42:09  ● web  ── ↻ views.py changed, reloading ─────────────────────────
10:42:10  ● web  ✔ Reloaded in 468ms
 ◆ dev │ ● Django running │ ● CSS built 81ms │ ↕ 5 ▁▁▁▃█ │ 2xx 4  4xx 1 │ GET 5 │ ✖ 0 ▲ 0 │ ↻ 1  ✦ 0 │ up 14s
```

The startup panel lists the local, network and admin URLs, your Python
environment and the Django and Tailwind versions. After it:

- **Log lines** have a time and a source (`css`, `web`, `dev`). Each request
  gets a colored status. In tracebacks, lines from your own files are
  highlighted and lines from libraries are dimmed. If Django stops, the error
  is repeated at the end. The same line printed several times in a row is
  shown once with a count (`×4`). Each reload is marked with a divider line.
- **The status bar** (last line, real terminals only) shows whether Django and
  the CSS build are up, the request count, a one-minute activity graph,
  counts by status and by method, errors and warnings, reloads, CSS rebuilds
  and uptime. On narrow terminals it leaves out the less important parts. It
  never appears in CI or when output is piped. Turn it off with `UI_ANIMATE=0`.
- **A session summary** is printed when the server stops: how long startup
  took, request and status counts, reloads, CSS builds, and how many errors
  and warnings there were.
- **Typed input goes to Django**, so `breakpoint()` / `pdb` prompts work
  inside `npm run dev`. Start a line with `css:` to send it to Tailwind
  instead.

| Option | Effect |
| --- | --- |
| `npm run dev -- 9000` | Serve on another port (on 127.0.0.1) |
| `npm run dev -- 0.0.0.0:9000` | Serve on your network too (or set `DJANGO_ADDR`) |
| `npm run dev -- [::1]:8000` | IPv6 (`[::]:8000` for every IPv6 interface) |
| `npm run dev -- --help` | Show all options |
| `PYTHON=python3 npm run dev` | Use a specific Python instead of the auto-detected venv (`PYTHON="py -3"` works too) |
| `NO_COLOR=1` / `FORCE_COLOR=1` | Turn terminal colors off / force them on |
| `UI_ASCII=1` | ASCII symbols, for consoles that show `?` or boxes instead of `✔ ╭ ●` |
| `UI_ANIMATE=0` | No live status bar |

Python is picked in this order: `PYTHON`, then the activated virtualenv
(`VIRTUAL_ENV`), then `venv/`, `.venv/` or `env/` in the project, then the
system Python (`python` / `py -3` on Windows, `python3` / `python` elsewhere).

Addresses are checked before anything starts, and the processes are started
without a shell. Values like `8000;calc` are rejected and can't run commands.

The code is split into small modules in [`scripts/dev/`](scripts/dev/):

| Module | Job |
| --- | --- |
| `address.mjs` | parses and validates the address (IPv4, IPv6, host names) and builds the URLs |
| `preflight.mjs` | finds Python and the Tailwind CLI, checks packages and the port |
| `exec.mjs` | starts programs without a shell (and quotes `.cmd`/`.bat` Pythons safely) |
| `supervisor.mjs` | runs both processes with `concurrently`, tracks exits, stops the whole process tree |
| `lines.mjs` | turns output chunks into lines (UTF-8 safe, `\r\n`, prompts without a newline) |
| `parser.mjs` | sorts lines into requests, tracebacks, reloads, builds, … |
| `stats.mjs` | session counters |
| `render.mjs` | draws the panels, log lines and status bar |
| `terminal.mjs` | writes output and keeps the status bar pinned |

Run `npm test` to check them. The end-to-end tests start Django for real
(they are skipped when the project's Python can't import Django).

#### Upgrading from the previous `npm run dev`

Nothing changes in how you run it. `npm run dev`, `npm run dev -- <addr>`,
`DJANGO_ADDR`, `PYTHON`, `NO_COLOR`, `FORCE_COLOR` and `UI_ASCII` work as
before. A few things behave differently:

- **The address is checked first.** An invalid one exits with code 2 and an
  explanation. Before, it was passed straight to Django. A host without a port
  (`0.0.0.0`) now uses port 8000, where Django used to reject it.
- **`PYTHON` is a command, not a shell snippet.** Quotes group words
  (`PYTHON="py -3"`, or a quoted path with spaces). Shell syntax such as `&&`,
  pipes or `$VARS` is not interpreted any more.
- **Tailwind runs as `node node_modules/@tailwindcss/cli/...`** rather than the
  `tailwindcss` shim on `PATH`. The CLI and its options are the same.
- **Typed input goes to Django** (it used to go to Tailwind).
- **Exit codes:** 0 after Ctrl+C or a clean stop, 1 when a process fails or a
  check fails, 2 for invalid arguments.
- **`npm test`** now runs the script tests. It used to be a placeholder that
  always failed.
- **New switch:** `UI_ANIMATE=0`. In `CI`, `CI=false` / `CI=0` now count as
  "not CI".

Or run them separately:

```bash
python manage.py runserver_plus   # or: python manage.py runserver
npm run watch:css
```

Before deploying, run `npm run build:css` followed by
`python manage.py collectstatic`.

## Running Tests

```bash
python manage.py test
```

The `customauth` tests cover registration, email confirmation, login
(including safe `?next=` redirects and case-insensitive email), and the
forgot/reset password flow. Emails are captured in memory during tests, so
no SMTP setup is needed.

## Auth Notes

- Emails are stored lowercase and matched case-insensitively at login.
- New accounts stay inactive until the confirmation link is clicked.
- The forgot-password form shows the same message whether or not the email
  has an account, so it can't be used to discover registered emails.
- Password reset links expire after 1 hour and work only once.

## Pointing the Repo at Your Own GitHub Remote

Check your current remote:

```bash
git remote -v
```

Replace the template's remote with your own repository:

```bash
git remote remove origin
git remote add origin git@github.com:<your-username>/<your-repo>.git
git push -u origin main
```
