/**
 * Which Pulse this is, and where the other one lives. v1 is the original
 * dashboard (tag `v1`), kept online as shipped so the two can be compared.
 */

/** Bumped when the What's new panel gains a new release; drives the badge's "unseen" dot. */
export const APP_VERSION = 2;

/**
 * Where Pulse v1 is deployed, set per environment (e.g. a v1 subdomain).
 * Unset means v1 isn't deployed yet, so the panel doesn't offer a link.
 */
export const V1_URL: string | null = process.env.NEXT_PUBLIC_PULSE_V1_URL || null;

/** Everything that changed between the v1 tag and the current main branch. */
export const CHANGELOG_URL = "https://github.com/usmankadai/Pulse/compare/v1...main";
