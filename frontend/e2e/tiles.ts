import { expect, type Page } from '@playwright/test'

// The map's tile servers: tests block them, so a run never depends on the
// internet. Matched on the exact host, not a pattern that could match a
// look-alike address (CodeQL's "missing regular expression anchor").
const TILE_HOSTS = new Set(['tile.openstreetmap.org', 'server.arcgisonline.com'])

export const isMapTile = (url: URL) => TILE_HOSTS.has(url.hostname)

// A place's page loads its small map late, and the map library adds the
// building's label empty and fills it a moment later. axe must not start in
// between: an empty label has no name. Waiting for "no empty label" is not
// enough, as it also holds while there is no map yet.
export async function placeMapReady(page: Page) {
  await expect(page.getByRole('region', { name: 'איפה זה' }).locator('.map-code')).toHaveText(/\S/)
}
