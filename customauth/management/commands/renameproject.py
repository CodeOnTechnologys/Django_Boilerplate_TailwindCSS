# management/commands/renameproject.py

import glob
import importlib.util
import keyword
import os
import re
import shutil

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError

# Keep these rules in sync with checkFolderName() in scripts/setup.mjs.
RESERVED_FOLDERS = {
    'venv', 'env', 'node_modules', 'static', 'static_src', 'staticfiles', 'media',
    'templates', 'logs', 'scripts', 'examples', 'customauth', 'dashboard',
}
WINDOWS_DEVICES = re.compile(r'^(con|prn|aux|nul|com[0-9]|lpt[0-9])$', re.IGNORECASE)


def validate_folder_name(name, base):
    """Returns a list of reasons `name` can't be the project folder (empty if it's fine)."""
    problems = []
    if not 2 <= len(name) <= 50:
        problems.append("must be 2-50 characters long")
    if not re.fullmatch(r'[A-Za-z0-9_]*', name):
        problems.append("may only contain letters, digits and underscores (no hyphens, spaces or dots)")
    if not re.match(r'[A-Za-z_]', name) or name.startswith('__'):
        problems.append("must not start with a digit or a double underscore")
    if WINDOWS_DEVICES.match(name):
        problems.append("is a reserved Windows device name (CON, NUL, COM1, ...)")
    if name.lower() in RESERVED_FOLDERS:
        problems.append("is a reserved project folder (venv, static, logs, ...)")
    if any(entry.lower() == name.lower() for entry in os.listdir(base)):
        problems.append("a file or folder with that name already exists")
    if name.isidentifier() and (keyword.iskeyword(name) or importlib.util.find_spec(name) is not None):
        problems.append("is a Python keyword or an installed module (django, test, ...)")
    return problems


class Command(BaseCommand):
    help = (
        "Renames the project package (the folder holding settings.py) and "
        "updates every reference to it in manage.py and the package's .py files."
    )

    def add_arguments(self, parser):
        parser.add_argument('old', type=str, help="current project name")
        parser.add_argument('new', type=str, help="new project name (a valid Python identifier)")

    def handle(self, *args, **options):
        old = options["old"]
        new = options["new"]
        base = str(settings.BASE_DIR)
        old_dir = os.path.join(base, old)
        new_dir = os.path.join(base, new)

        if old == new:
            raise CommandError("The new name is the same as the current one.")
        if not os.path.isfile(os.path.join(old_dir, 'settings.py')):
            raise CommandError(f"'{old}' is not the project package (no {old}/settings.py found).")
        problems = validate_folder_name(new, base)
        if problems:
            hint = re.sub(r'[\s\-.]+', '_', new).strip('_').lower() or 'my_project'
            raise CommandError(
                f"'{new}' can't be used as the project folder name:\n  - "
                + "\n  - ".join(problems)
                + f"\nTry something like '{hint}'."
            )

        projectfiles = [os.path.join(base, "manage.py")]
        projectfiles += glob.glob(os.path.join(old_dir, "**", "*.py"), recursive=True)
        changed = 0
        for pythonfile in projectfiles:
            with open(pythonfile, 'r', encoding='utf-8') as file:
                filedata = file.read()
            if old not in filedata:
                continue
            with open(pythonfile, 'w', encoding='utf-8') as file:
                file.write(filedata.replace(old, new))
            changed += 1

        # Stale bytecode still carries the old module paths.
        for cache in glob.glob(os.path.join(old_dir, "**", "__pycache__"), recursive=True):
            shutil.rmtree(cache, ignore_errors=True)

        os.rename(old_dir, new_dir)
        self.stdout.write(self.style.SUCCESS(f"Renamed {old}/ -> {new}/ ({changed} file(s) updated)."))
