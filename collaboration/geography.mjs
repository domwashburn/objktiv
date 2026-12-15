import { timingSafeEqual } from "node:crypto";

const names = new Intl.DisplayNames(["en"], {
  type: "region",
  fallback: "none",
});
const states = {
  AL: "Alabama",
  AK: "Alaska",
  AZ: "Arizona",
  AR: "Arkansas",
  CA: "California",
  CO: "Colorado",
  CT: "Connecticut",
  DE: "Delaware",
  DC: "District of Columbia",
  FL: "Florida",
  GA: "Georgia",
  HI: "Hawaii",
  ID: "Idaho",
  IL: "Illinois",
  IN: "Indiana",
  IA: "Iowa",
  KS: "Kansas",
  KY: "Kentucky",
  LA: "Louisiana",
  ME: "Maine",
  MD: "Maryland",
  MA: "Massachusetts",
  MI: "Michigan",
  MN: "Minnesota",
  MS: "Mississippi",
  MO: "Missouri",
  MT: "Montana",
  NE: "Nebraska",
  NV: "Nevada",
  NH: "New Hampshire",
  NJ: "New Jersey",
  NM: "New Mexico",
  NY: "New York",
  NC: "North Carolina",
  ND: "North Dakota",
  OH: "Ohio",
  OK: "Oklahoma",
  OR: "Oregon",
  PA: "Pennsylvania",
  RI: "Rhode Island",
  SC: "South Carolina",
  SD: "South Dakota",
  TN: "Tennessee",
  TX: "Texas",
  UT: "Utah",
  VT: "Vermont",
  VA: "Virginia",
  WA: "Washington",
  WV: "West Virginia",
  WI: "Wisconsin",
  WY: "Wyoming",
};
const minimum = 5;
const today = () => Math.floor(Date.now() / 86400000);

// Suppress small places before the data reaches the admin API.
function breakdown(totals, label) {
  let other = 0;
  const rows = [];
  for (const [code, opens] of totals) {
    if (code && opens >= minimum) rows.push({ name: label(code), opens });
    else other += opens;
  }
  rows.sort((a, b) => b.opens - a.opens || a.name.localeCompare(b.name));
  if (other) rows.push({ name: "Other or unknown", opens: other });
  return rows;
}

export function geography({ sql }, secret, vercel = false) {
  const key = Buffer.from(secret || "");
  const enabled = vercel || key.length > 0;
  const purge = () =>
    sql("DELETE FROM location_opens WHERE day < ?").run(today() - 29);

  async function record(headers) {
    if (
      !enabled ||
      headers.cookie ||
      headers.authorization ||
      headers.dnt === "1" ||
      headers["sec-gpc"] === "1"
    )
      return;
    const supplied = Buffer.from(headers["x-objectify-geo-key"] || "");
    if (
      !vercel &&
      (supplied.length !== key.length || !timingSafeEqual(supplied, key))
    )
      return;

    // Only accept coarse codes overwritten by the trusted ingress. Never
    // geolocate an IP, or take a location from the request body or URL.
    const cc = (
      headers[vercel ? "x-vercel-ip-country" : "x-objectify-country"] || ""
    ).toUpperCase();
    const region = (
      headers[vercel ? "x-vercel-ip-country-region" : "x-objectify-region"] ||
      ""
    ).toUpperCase();
    const country =
      /^[A-Z]{2}$/.test(cc) && cc !== "ZZ" && names.of(cc) ? cc : "";
    const state =
      country === "US" && Object.hasOwn(states, region) ? region : "";
    await sql(`INSERT INTO location_opens(day,country,state,opens) VALUES(?,?,?,1)
      ON CONFLICT(day,country,state) DO UPDATE SET opens=location_opens.opens+1`).run(
      today(),
      country,
      state,
    );
  }

  async function summary() {
    if (!enabled) return null;
    const countries = new Map(),
      regions = new Map();
    let total = 0;
    for (const {
      country,
      state,
      opens,
    } of await sql(`SELECT country,state,SUM(opens) AS opens
      FROM location_opens WHERE day >= ? GROUP BY country,state`).all(
      today() - 29,
    )) {
      countries.set(country, (countries.get(country) ?? 0) + opens);
      if (country === "US") regions.set(state, opens);
      total += opens;
    }
    return {
      minimum,
      total,
      countries: breakdown(countries, (code) => names.of(code)),
      states:
        countries.get("US") >= minimum
          ? breakdown(regions, (code) => states[code])
          : [],
    };
  }
  return { enabled, record, summary, purge };
}
