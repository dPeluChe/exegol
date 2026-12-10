/** Pure: Chromium's user agent without the `Electron/x` token and the app's own name before
 *  `Chrome/`. Sites that sniff the agent (Kitsu, Google sign-in) read "Electron 41" as an old or
 *  embedded browser and refuse the page */
export function plainChromeUserAgent(ua: string): string {
  return ua
    .replace(/\s+Electron\/\S+/g, "")
    .replace(
      /\(KHTML, like Gecko\)(?:\s+(?!Chrome\/)\S+\/\S+)+\s+Chrome\//,
      "(KHTML, like Gecko) Chrome/",
    )
    .trim();
}
