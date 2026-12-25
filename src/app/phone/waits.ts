// How long the app waits for what, in milliseconds. All in one place, so that a test can make a long day short.
export const waits = {
  storage: 10_000, // for this phone to confirm that something is stored
  opening: 60_000, // for the storage to open at the start
  reply: 20_000, // for an answer from the server, and longer when much is sent, see api.ts
  bundle: 60_000, // for the forms and the schedule, which are bigger
  photo: 30_000, // for the receipt of a picture
  retry: 3_000, // before the first new try, then twice as long each time
  longest: 60_000, // between two tries
  quiet: 300_000, // between two looks at the server while everything is sent
  calm: 2_000, // after the page has opened, before the browser is asked to change to a new version, see update.ts
  silence: 90_000, // of the window that is sending, before another one takes over
  rest: 500, // after a change of screen or a question, so that a double tap never presses what comes next
};
