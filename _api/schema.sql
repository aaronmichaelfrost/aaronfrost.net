-- Storefront A/B counts: one row per day, site, event and traffic source. No cookies, no IPs.
CREATE TABLE IF NOT EXISTS hits (
  day  TEXT NOT NULL,   -- YYYY-MM-DD (UTC)
  site TEXT NOT NULL,   -- aaronstools.dev | sigmalabs.tools
  ev   TEXT NOT NULL,   -- visitor (first view in that browser) | view | buy (Buy button clicked)
  src  TEXT NOT NULL,   -- referrer host, 'split' (came through aaronfrost.net/tools) or 'direct'
  n    INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, site, ev, src)
);
