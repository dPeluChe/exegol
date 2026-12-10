import { describe, expect, it } from "vitest";
import { plainChromeUserAgent } from "./user-agent";

describe("plainChromeUserAgent", () => {
  it("drops the Electron and app tokens and keeps the Chrome one", () => {
    const ua =
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Exegol/0.6.1 Chrome/146.0.7680.65 Electron/41.2.0 Safari/537.36";
    expect(plainChromeUserAgent(ua)).toBe(
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/146.0.7680.65 Safari/537.36",
    );
  });

  it("also drops a renamed app token and leaves a plain Chrome agent as it is", () => {
    const chrome =
      "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/146.0.7680.65 Safari/537.36";
    expect(
      plainChromeUserAgent(
        chrome
          .replace("Gecko) ", "Gecko) Exegol-TEST/0.6.1 ")
          .replace(" Safari", " Electron/41.2.0 Safari"),
      ),
    ).toBe(chrome);
    expect(plainChromeUserAgent(chrome)).toBe(chrome);
  });
});
