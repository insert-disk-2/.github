<picture>
  <source media="(prefers-color-scheme: dark)" srcset="brand/logo-games-dark.svg">
  <img src="brand/logo-games-light.svg" width="420" alt="Insert Disk 2 Games logo: a blue floppy disk with a 2 on its label, next to the words Insert Disk 2, a prompt cursor and GAMES beneath">
</picture>

# insert-disk-2/.github

The public face of Insert Disk 2 Games on GitHub, in one repository:

- the **organization profile** at <https://github.com/insert-disk-2>,
- the **brand**: the marks, the palette, the pixel face, a [brand guide](brand/README.md) and a [copy deck](brand/descriptions.md) of ready-to-paste descriptions,
- the **website** at <https://insert-disk-2.github.io/.github/>, published with GitHub Pages,
- the **community defaults** that every repository of the organization inherits unless it has its own,
- and the **tools** that generate, render and check all of it.

## Layout

| Path | What it holds |
| --- | --- |
| [`profile/`](profile) | `README.md`, the organization profile, and its two theme banners in `assets/`. |
| [`brand/`](brand) | The marks as SVG, their 1024 px PNGs in `png/`, the [brand guide](brand/README.md) with its figures in `guide/`, and the [copy deck](brand/descriptions.md). |
| [`docs/`](docs) | The website: `index.html`, a `404.html` that works at any address, and `assets/`. |
| [`.github/`](.github) | The community defaults: contributing guide, code of conduct, security policy, support guide, issue forms and pull request template. |
| [`tools/`](tools) | `build.mjs`, `render.mjs` and `check.mjs`; in `compositions/`, one module per generated set (brand, guide, profile, site); in `lib/`, the palette, the pixel face, the marks and shared helpers; and the tests in `test/`. |

Every SVG and PNG in `brand/`, `profile/assets/` and `docs/assets/` is generated from the code in `tools/`. Change the code, not the files: `node tools/build.mjs --check` fails when a generated file no longer matches.

## Working on it

You need Node.js 22.18 or newer (24.2 or newer on the 24 line), Google Chrome or Microsoft Edge, and PowerShell 7 (`pwsh`) on the `PATH`. There are no npm packages and nothing to install. The tools find Chrome or Edge in their usual places; set `CHROME_PATH` to use another Chromium-based browser.

| Task | Command | What it does |
| --- | --- | --- |
| Regenerate | `node tools/build.mjs` | Writes every generated SVG, then renders the PNGs in one browser session. Name compositions to do less, as in `node tools/build.mjs brand guide`. |
| Preview | `node tools/render.mjs` | Renders every SVG and page in `brand/`, `profile/` and `docs/` to `temp/preview/`, light and dark: each SVG at 2×, a contact sheet per folder (`_sheet.light.png`, `_sheet.dark.png`) and each page at 1440 and 390 px wide. It fails on broken images, console errors and requests that leave the computer. |
| Check generated files | `node tools/build.mjs --check` | Fails if an SVG or PNG differs from what the code generates. |
| Check the rules | `node tools/check.mjs` | SVG constraints, links and image paths, English only, no placeholders. |
| Test the tools | `node --test "tools/test/*.test.mjs"` | Runs the tests of the tools, the compositions and the copy deck. |

Run the last three before every commit. `temp/` is ignored by git.

## One-time setup on GitHub

Some settings live on GitHub, not in this repository. Do these once, after the first push.

- [ ] **Keep this repository public.** GitHub shows the organization profile and applies the community defaults only from a public `.github` repository.
- [ ] **Upload the avatar.** On the organization's [settings page](https://github.com/organizations/insert-disk-2/settings/profile), click **Upload new picture** and choose `brand/png/icon-1024.png`.
- [ ] **Fill in the profile.** On the same page, set the display name and the description from the [copy deck](brand/descriptions.md#organization-profile), and a public **email** address. The code of conduct and the security policy send people to the address shown on the profile, so it has to be set.
- [ ] **Enable private vulnerability reporting.** In each public repository, open **Settings**, then **Advanced Security** in the **Security and quality** part of the sidebar, and click **Enable** next to **Private vulnerability reporting**. The security policy sends reporters to the **Report a vulnerability** button this adds. To switch it on for new repositories automatically, create a security configuration with private vulnerability reporting enabled under the organization's **Settings**, **Advanced Security**, **Configurations**, and make it the default for new public repositories.
- [ ] **Keep the issue labels.** The issue forms add the labels `bug` and `enhancement`. GitHub only applies labels that exist, so both must exist in this repository and in every repository that uses the forms. GitHub creates both in new repositories by default.
- [ ] **Publish the website.** In this repository, open **Settings**, then **Pages**. Under **Build and deployment**, choose **Deploy from a branch**, the branch `main` and the folder `/docs`, and click **Save**. After the first deployment, the site should be at <https://insert-disk-2.github.io/.github/>, the address in `SITE_URL` in [`tools/lib/site.mjs`](tools/lib/site.mjs). Put it in the organization's URL field.

  GitHub documents no restriction for a repository named `.github`, but if the site appears at another address, or not at all:

  1. Publish `docs/` from another repository, such as one named `insert-disk-2.github.io`, or give it a custom domain.
  2. Set `SITE_URL` in `tools/lib/site.mjs` to the new address.
  3. Run `node tools/check.mjs` and update every address it reports. It reports addresses on `insert-disk-2.github.io` that don't start with `SITE_URL`, and in `docs/` also those that lead to no file. If the new address is `https://insert-disk-2.github.io/`, the old one starts with it, so also search the repository for `insert-disk-2.github.io/.github` and replace what is left.
  4. Run `node --test "tools/test/*.test.mjs"`, which checks the page head against `SITE_URL`, and update the organization's URL field.
- [ ] **Upload the social preview.** In this repository's **Settings**, click **Edit** under **Social preview**, then **Upload an image**, and choose `docs/assets/social-card.png`. It is 1280 × 640 px, the size GitHub recommends for the best display.
- [ ] **Fill in the About box** of this repository with the description, website and topics from the [copy deck](brand/descriptions.md#this-repository).
- [ ] **Check the result.**
  - Open <https://github.com/insert-disk-2> in light and in dark mode: the banner has to switch with the theme. GitHub doesn't document whether organization profiles resolve a relative `srcset`. If the dark banner doesn't load, point its `srcset` in `profile/README.md` to the file's absolute address, `https://raw.githubusercontent.com/insert-disk-2/.github/main/profile/assets/banner-dark.svg`.
  - Open this repository and the [brand guide](brand/README.md) in both modes: the logo and the figures switch with the theme in the same way.
  - Open the website in both themes, open an address that doesn't exist to see the 404 page, and share the site's address somewhere that shows link previews to see the social card.

## Rights

The brand assets in this repository, which are the marks, the pixel face, the banners, the website's artwork and the figures of the brand guide, are © Insert Disk 2 Games. All rights reserved.

This repository has no license file, and GitHub can't apply one to a whole organization: every other Insert Disk 2 repository carries its own license. The code of conduct is adapted from the Contributor Covenant 3.0 and keeps its CC BY-SA 4.0 license, as its attribution says.
