/**
 * Tests for the i18next language-detection config used by initI18n().
 *
 * We cannot call initI18n() directly here — it relies on Vite's import.meta.glob
 * and on the project's global type augmentation.  Instead we exercise the same
 * detector module (`i18next-browser-languagedetector`) and the same supportedLngs
 * list with an isolated i18next instance, mirroring the production wiring.
 *
 * Covered behaviour:
 *   ?lang=cimode → i18next.language === "cimode" (debug mode echoes keys verbatim)
 *   ?lang=de     → i18next.language === "de"
 *   no querystring → falls through to navigator detection
 */

import i18next, { type i18n as I18n } from "i18next";
import LanguageDetector from "i18next-browser-languagedetector";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

// The exact supportedLngs list shipped in initI18n.  If this list changes there,
// it must change here too — keeping them in sync is the whole point of the test.
const SUPPORTED_LNGS = ["de", "en", "fr", "es", "pl", "cimode"];

function setLocation(search: string): void {
  // jsdom permits direct mutation of the URL via history.replaceState.
  globalThis.history.replaceState({}, "", `/${search}`);
}

async function initWithDetector(): Promise<I18n> {
  const instance = i18next.createInstance();
  await instance
    .use(
      new LanguageDetector(null, { order: ["querystring", "navigator"], lookupQuerystring: "lang" })
    )
    .init({
      supportedLngs: SUPPORTED_LNGS,
      fallbackLng: false,
      nonExplicitSupportedLngs: true,
      defaultNS: "template",
      ns: ["template"],
      resources: {
        en: { template: { hello: "Hello" } },
        de: { template: { hello: "Hallo" } },
      },
      interpolation: { escapeValue: false },
    });
  return instance;
}

describe("language detection — querystring + supportedLngs", () => {
  // Snapshot the original URL so we don't leak querystring state between tests.
  const originalSearch = globalThis.location.search;
  beforeEach(() => {
    setLocation("");
  });
  afterEach(() => {
    setLocation(originalSearch);
  });

  it("`?lang=cimode` is accepted and i18next enters CI mode", async () => {
    setLocation("?lang=cimode");
    const i18n = await initWithDetector();
    expect(i18n.language).toBe("cimode");
    // In cimode i18next returns the translation KEY rather than the value.
    expect((i18n.t as (k: string) => string)("hello")).toBe("hello");
  });

  it("`?lang=de` switches the active language to German", async () => {
    setLocation("?lang=de");
    const i18n = await initWithDetector();
    expect(i18n.language).toBe("de");
    expect((i18n.t as (k: string) => string)("hello")).toBe("Hallo");
  });

  it("falls back to navigator detection when no `?lang=` is present", async () => {
    setLocation("");
    const i18n = await initWithDetector();
    // jsdom's navigator.language is typically "en-US"; i18next keeps the raw
    // detected value in `i18n.language` but resolves lookups via the base "en"
    // thanks to nonExplicitSupportedLngs.  The detector must NOT activate cimode
    // unless explicitly requested via querystring.
    expect(i18n.language).not.toBe("cimode");
    // resolvedLanguage is the value i18next actually uses for lookups.
    expect(SUPPORTED_LNGS).toContain(i18n.resolvedLanguage);
  });
});
