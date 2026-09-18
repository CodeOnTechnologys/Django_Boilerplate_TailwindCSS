# Django Boilerplate

A starter Django project with a custom auth flow (login, registration with
email confirmation, forgot/reset password, profile), a Jazzmin-themed admin,
a basic dashboard app, and Tailwind CSS compiled locally (no CDN).

[![python-version](https://img.shields.io/badge/Python-3.12-blue)](https://www.python.org/)
[![django-version](https://img.shields.io/badge/Django-5.0.3-green)](https://www.djangoproject.com/)

## Features

- Custom auth app (`customauth`): login, logout, registration with email
  confirmation, forgot/reset password, user profile
- Basic dashboard app (`dashboard`)
- Django admin themed with [django-jazzmin](https://github.com/farridav/django-jazzmin)
- `django-extensions` for extra management commands (e.g. `runserver_plus`)
- Django REST Framework installed and ready to wire up
- Tailwind CSS v4, compiled locally via the Tailwind CLI (no CDN script)

## Development Setup

1. Create a repository from this template or clone it

   ```Python
   git clone git@github.com:CodeOnTechnologys/Django_Boilerplate_TailwindCSS.git
   ```
2. Create and activate a virtual environment

   ```Python
   python -m venv venv
   source venv/bin/activate        # Windows: venv\Scripts\activate
   ```
3. Install Python dependencies

   ```Python
   pip install -r requirements.txt
   ```
4. Create your local settings from the example -> cp for linux and copy for windows

   ```Python
   cp examples/local_settings.example Django_Boilerplate_TailwindCSS/local_settings.py

   copy examples\local_settings.example Django_Boilerplate_TailwindCSS\local_settings.py
   ```

   `SECRET_KEY` generates itself automatically on first run — nothing to
   do there. Edit `local_settings.py` to set `SITE_NAME` (used in page
   titles and emails), `ALLOWED_HOSTS`, your database, and email (Gmail
   SMTP) settings — registration and password reset emails won't send
   until email is configured.
5. Create the logs directory if it doesn't already exist

   ```Python
   mkdir -p logs
   ```
6. (Optional) Rename the project from `Django_Boilerplate_TailwindCSS` to your own name

   ```Python
   python manage.py renameproject Django_Boilerplate_TailwindCSS <your_project_name>
   ```
7. Apply migrations

   ```Python
   python manage.py migrate
   ```
8. Create a superuser

   ```Python
   python manage.py createsuperuser
   ```

## Tailwind CSS Setup

Tailwind is compiled locally with the Tailwind CLI via npm — not loaded from
a CDN. Requires [Node.js](https://nodejs.org/) and npm.

1. Install frontend dependencies
   ```JavaScript
   npm install
   ```
2. Build Tailwind once (minified), or watch for changes:
   ```JavaScript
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

```JavaScript
npm run dev
```

Or run them separately:

```Python
python manage.py runserver_plus   # or: python manage.py runserver
npm run watch:css
```

Before deploying, run `npm run build:css` followed by
`python manage.py collectstatic`.

**Git Hub **

Check your current repository

```JavaScript
git remote -v
```

If you want to completely remove the old GitHub connection

```JavaScript
git remote remove origin
git remote add origin git@github.com:CodeOnTechnologys/Testing.git
git push -u origin main
```
