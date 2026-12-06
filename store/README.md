# Plugin store publication

The planned self-managed store is published from the `stable` branch of
`faliska/open-fantasy-manager`. Plugin manifests and their files use URLs under
`https://raw.githubusercontent.com/faliska/open-fantasy-manager/stable/store/`.
The Bundesliga, EPL and WorldCup2026 manifests in this branch are prepared to
download their files from that location.

The transition is not complete: `scripts/startup.ts` still fetches the
third-party default store, and `default_store.json` still lists third-party
manifests. Existing installations therefore continue to use their current
plugin URLs and settings.

## Publishing and transition

1. Publish the plugin source files and prepared manifests to `stable` before
   adding their manifest URLs to the self-managed default store. Check that
   every published manifest and every file it references can be downloaded.
2. Publish the self-managed `default_store.json` on `stable` and verify it and
   all its references. Publish Eurovision only after its files are available on
   `stable`, its manifest points to them, and all URLs have been verified.
3. Implement and test the startup transition separately. Plugin records are
   identified by URL, so simply adding new URLs would create duplicate records
   rather than preserve an existing plugin's settings and enabled state.
   Handle existing third-party installations and new installations explicitly,
   including unavailable stores, failed downloads, installation and upgrades.
4. Only then change the startup default to the verified self-managed store.

When updating a published plugin, keep its manifest and files together on
`stable` and increment the plugin's manifest version when its files change:
startup uses that version to decide whether to download an installed plugin
again. Test compatibility before publishing; updates on `stable` affect
installations that use these URLs.
