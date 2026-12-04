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

## Quick Setup

Requires Python 3.10+ and Node.js 20.12+. After cloning, run:

```bash
npm run setup
npm run dev
```

`npm run setup` walks through everything below in the terminal: it creates a
`venv/`, installs Python and npm packages, creates `local_settings.py` (asking
for a site name), builds Tailwind, applies migrations, and offers to create a
superuser. It's safe to re-run; use `npm run setup -- --yes` to skip prompts.
`npm run dev` uses the `venv/` Python automatically.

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
