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
◆  Checking tools                                       1/7 ━━──────────
│  ✔ Node.js                                                    v24.18.0
│  ✔ Python  system                                              v3.12.7
│
◆  Virtual environment                                  2/7 ━━━─────────
│  ✔ Creating venv/                                                 5.4s
│
◆  Python packages                                      3/7 ━━━━━───────
│  ✔ Installing requirements.txt                                   25.0s
│
◆  Local settings & logs                                4/7 ━━━━━━━─────
│  ◇ What is your site called? · My App
│  ◇ Which OS are you on? · Windows
│  Windows · Command Prompt
│  $ copy examples\local_settings.example Django_Boilerplate_TailwindCSS\local_settings.py
│  ✔ Created local_settings.py  SITE_NAME = My App
│  $ mkdir logs
│  ✔ Created logs/  debug.log and warnings.log are written here
│
◆  Tailwind CSS                                         5/7 ━━━━━━━━━───
│  ✔ Installing npm packages                                       14.4s
│  ✔ Building static/css/tailwind.css                               0.5s
│
◆  Database                                             6/7 ━━━━━━━━━━──
│  ✔ Applying migrations                                            1.2s
│
◆  Admin account                                        7/7 ━━━━━━━━━━━━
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
| Tailwind CSS | Runs `npm install` and builds `static/css/tailwind.css` |
| Database | Runs `migrate` |
| Admin account | Offers to run `createsuperuser` (skipped if a superuser exists) |

It's safe to re-run: finished steps are skipped or finish instantly. If a
step fails, the end of its output is shown with a hint on how to fix it.

| Option | Effect |
| --- | --- |
| `npm run setup -- --yes` (or `-y`) | Accept all defaults, never prompt (good for CI) |
| `npm run setup -- --no-superuser` | Skip the superuser step |

Email settings in `local_settings.py` are placeholders — registration and
password reset emails won't send until you fill them in.

### npm scripts

| Command | Description |
| --- | --- |
| `npm run setup` | Interactive one-command project setup |
| `npm run dev` | Django dev server + Tailwind watcher in one terminal |
| `npm run build:css` | One-off minified Tailwind build |
| `npm run watch:css` | Rebuild Tailwind on every save |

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

It prints a banner with the local and admin URLs, then streams both
processes with timestamped, labelled output. Stopping one (or pressing
Ctrl+C) stops both.

```text
  ╭─────────────────────────────────────────────────────────╮
  │  ◆ Django Boilerplate dev server                        │
  │                                                         │
  │  Local  http://127.0.0.1:8000/                          │
  │  Admin  http://127.0.0.1:8000/management/               │
  │  CSS    static_src/input.css → static/css/tailwind.css  │
  │  Python venv/                                           │
  │                                                         │
  │  Press  Ctrl+C to stop both processes                   │
  ╰─────────────────────────────────────────────────────────╯

00:42:45  CSS  │ Done in 76ms
00:42:45  WEB  │  * Running on http://127.0.0.1:8000
```

| Option | Effect |
| --- | --- |
| `npm run dev -- 0.0.0.0:9000` | Serve on a different address/port (or set `DJANGO_ADDR`) |
| `PYTHON=python3 npm run dev` | Use a specific Python instead of the auto-detected `venv/` |
| `NO_COLOR=1` / `FORCE_COLOR=1` | Turn terminal colors off / force them on |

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
