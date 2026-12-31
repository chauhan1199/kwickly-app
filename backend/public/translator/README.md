Free translator for typed text (chat, job details, reviews), used by the mobile app and the admin panel.
It runs on the user's own phone or computer; no text is sent to this server or to anyone else. Mozilla Public License 2.0.

- `engine.js`, `engine-wasm.bin` (gzip of bergamot-translator-worker.wasm): npm `@browsermt/bergamot-translator` 0.4.9, unchanged.
  Source: https://github.com/browsermt/bergamot-translator
- `hi-*.bin`, `gu-*.bin` (gzip of model, lex, vocab): Mozilla Firefox Translations, English to Hindi and to Gujarati, version 3.0.
  Source: https://github.com/mozilla/translations
- `worker.js`, `app.html`, `app.js`: ours.

Devices keep these files for a year. When one of them changes, rename the folder (and `TRANSLATOR_PATH` in the app and the
admin panel) and raise the number in `STORE` in worker.js.
