import { setLocale } from "../src/i18n/index.ts";

/**
 * The existing interface tests assert Turkish wording. A test runner has no browser language, so the language
 * would otherwise be English; pin it explicitly. The i18n tests choose their own languages.
 */
setLocale("tr");
