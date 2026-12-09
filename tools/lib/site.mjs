/**
 * Site constants shared by compositions, pages and the checker.
 *
 * SITE_URL  Absolute base URL of the GitHub Pages site, which is published from
 *           `main` `/docs` of this repository. It ends with a slash, so
 *           `SITE_URL + 'assets/social-card.png'` is the URL of
 *           `docs/assets/social-card.png`. Every absolute link to the site starts
 *           with it; `tools/check.mjs` reports any that don't.
 * ORG_URL   The GitHub organization, without a trailing slash.
 *
 * If the site moves (another repository or a custom domain), change SITE_URL here
 * and run `node tools/check.mjs` to find every reference that needs updating.
 */

export const SITE_URL = 'https://insert-disk-2.github.io/.github/';

export const ORG_URL = 'https://github.com/insert-disk-2';
