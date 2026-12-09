# Plugin store publication

The self-managed store is published from the `stable` branch of
`faliska/open-fantasy-manager`. Plugin manifests and their files use URLs under
`https://raw.githubusercontent.com/faliska/open-fantasy-manager/stable/store/`.
The Bundesliga, EPL and WorldCup2026 manifests in this branch are prepared to
download their files from that location.

Startup fetches the self-managed catalog, falling back to the bundled catalog
if it is unavailable. The test environment continues to use its testing
plugin.

## Existing installations

Startup migrates the three original default plugin URLs after successfully
downloading their self-managed replacements. Settings and enabled state are
preserved. If a download fails, a conflicting new record already exists, or
the replacement is incompatible or older, the original record is left in
place and no duplicate is added. Resolve conflicts in the admin panel before
retrying. Custom plugin URLs are not changed.

## Publishing

Publish plugin files and their manifests to `stable` before adding the manifests
to the default store. Verify every published URL. Publish Eurovision only after
its files are available on `stable`, its manifest points to them, and all URLs
have been verified.

When updating a published plugin, keep its manifest and files together on
`stable` and increment the plugin's manifest version when its files change:
startup uses that version to decide whether to download an installed plugin
again. Test compatibility before publishing; updates on `stable` affect
installations that use these URLs.
