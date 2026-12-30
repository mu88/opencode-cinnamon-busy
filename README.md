# Cinnamon Busy Indicator for OpenCode Desktop

Show a pulsing bar on the OpenCode button in Cinnamon's Grouped Window List while a session in the window is working. The pulse indicates activity, not a completion percentage. It disappears when no open session is working, including when a turn ends, is cancelled, or waits for input.

## Requirements

- OpenCode Desktop V2 with GUI plugin contract `1.22`. Tested with OpenCode Desktop `2.6.7` and Cinnamon `6.6.9`.
- Cinnamon's Grouped Window List on X11. Native Wayland is not supported.
- One OpenCode window per Desktop process. The plugin skips the overlay if it cannot identify a unique window for the process.
- Bash at `/bin/bash`, `xprop`, and `flock`.

## Install

Add the package to `plugins` in your OpenCode `opencode.json(c)`. Keep any existing entries:

```jsonc
{
  "plugins": ["@mu88/opencode-cinnamon-busy@0.1.0"]
}
```

Enable **Cinnamon Busy Indicator** under **Settings → Extensions → Plugins** in OpenCode Desktop. The plugin requests `process` permission to run the local X11 helper. It does not send anything over the network. To disable it, turn it off there or remove the package entry from your configuration.

## Develop and release

On Linux, run `npm test`. The tests use a fake `xprop` and do not open windows or require a display. No `npm install` is needed to run them.

GitHub Actions runs `npm test` and uploads the npm tarball on every branch push and manual run. Pushes to other branches publish `X.Y.Z-alpha.<run-id>.<attempt>` under npm's `alpha` tag. A commit such as `chore(release): publish` on the default branch publishes to `latest` and creates a GitHub Release. Set the version in `package.json` and `gui/plugin.toml`; the commit message does not need the version. Manual runs only build and test. Published versions are immutable; release fixes under a new version.

The publishing job needs npm Trusted Publishing and fails before it is configured. For the first stable release, review `package.tgz` from the release run's `npm-package-*` artifact. Sign in with `npm login`, confirm the account with `npm whoami`, then publish that exact tarball with `npm publish ./package.tgz --access public` and complete npm's two-factor authentication prompt.

Once the package exists, configure [npm Trusted Publishing](https://docs.npmjs.com/trusted-publishers/) for GitHub Actions: owner `mu88`, repository `opencode-cinnamon-busy`, workflow `release.yml`, environment `npm`, and allow `npm publish`. Rerun the release workflow. The publish action skips the already published version and the release job creates the GitHub Release. Later releases use Trusted Publishing without a stored npm token.

[Do No Harm License](LICENSE.md)
