/*
 * Copy this file to `config.js` (same folder as index.html) and edit it.
 * config.js is git-ignored so your private URL never ends up on GitHub.
 */
window.SCHEDULE_CONFIG = {
  // REQUIRED. The "Web app" URL from Apps Script -> Deploy -> Manage deployments.
  // It ends in /exec. Treat it like a password: anyone who has it can read
  // and change your schedule.
  scriptUrl: "PASTE_YOUR_APPS_SCRIPT_WEB_APP_URL_HERE",

  // OPTIONAL. Must match the ACCESS_KEY script property in Apps Script, if you set one.
  // See docs/security.md before relying on this.
  accessKey: "",

  // Heading shown at the top of the page, and the name under the home-screen icon.
  title: "Our Schedule",
  shortTitle: "Schedule",

  // Who events can belong to. One to as many as you like (4-5 fits a phone well).
  // Colours are hex: #rgb or #rrggbb.
  people: [
    { name: "Alex", color: "#2563eb" },
    { name: "Sam",  color: "#7c3aed" }
  ],

  // An extra choice for events that involve everyone. Set to null to remove it.
  shared: { name: "Both", color: "#16a34a" },

  // Granularity of the time pickers, in minutes: 1, 5, 10, 15, 20, 30 or 60.
  timeStepMinutes: 15,

  // Start with past events visible?
  showPastByDefault: false,

  // Optional BCP 47 tag for date/time formatting, e.g. "en-GB", "de-DE".
  // Leave undefined to use the phone's own setting.
  locale: undefined
};
