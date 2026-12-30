# Contributing

Bug reports and pull requests are welcome. For larger changes, please open an issue first.

## Layout

- `app.py`: Flask routes
- `till/`: storage, barcode handling, product lookup, settings and speech
- `static/`: the browser interface, in plain HTML, CSS and JavaScript with no build step
- `tests/`: pytest suite, which runs without network access

## Guidelines

- Keep support for Python 3.9 and newer.
- Run `.venv/bin/pytest` before opening a pull request, and add tests for backend changes.
- Check interface changes at 800×480 and on a narrow phone screen.
- Put new behaviour that changes how play works behind a setting in `till/settings.py`.
- Database changes must upgrade existing databases in place.
