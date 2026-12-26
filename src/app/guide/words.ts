// The words of the guide. [A place] becomes a link to it, and *these words* are bold. Both stand on the screens exactly like that. A test
// watches it, so whoever gives a button another name is led to the sentences about it.

export const PLACES: Record<string, string> = {
  "Setup": "/setup", "Setup, Event": "/setup#event-title", "Setup, Scouts": "/setup#scouts-title",
  "Setup, Phones and admins": "/setup#phones-title", "Setup, Forms and screens": "/setup#forms-title",
  "Setup, Reports and tables": "/setup#tables-title", "Setup, Safety": "/setup#safety-title", "Pits": "/pits", "Results": "/results",
  "My reports": "/mine",
};

/** What to do, in the order of the days. */
export const DAYS: Record<string, string[]> = {
  "Weeks before": [
    "Make at least two admins in [Setup, Phones and admins]. The lead scout is one: only admins read whose phone a missing report is on.",
    "Change the forms Match and Pit for the new game, see Change a form. Add no others: result screens show the questions of these two.",
    "Let all scouts join. The address and the team code stand in [Setup, Scouts]. Two scouts called Avery need one letter more.",
    "Let everybody fill in each form in the practice event. A new server begins with it, and nothing counts there. Then all scout the same "
      + "robot of a video. Do their reports say the same? *All reports* in [Setup, Reports and tables] shows them below each other.",
    "Try one device of every kind, above all a Chromebook: save a report without signal, sign out of the device and sign in again. Is the "
      + "report still under [My reports]? If not, nobody signs out there before the app says *All sent*.",
  ],
  "A week before": [
    "When everybody has tried the app, load the event in [Setup, Event]. From then on everything counts. To try something more, go back to "
      + "the practice event first, and choose the real one again right after that.",
    "The Blue Alliance does not know your event? *Type a new event by hand*. The schedule comes only on the first morning.",
    "Put right what [Setup] says on top. In [Setup, Safety], the last copy on the second machine should be from last night.",
  ],
  "The day before": [
    "From now on only forms may change. No new version of the app goes onto the server.",
    "Open the app with signal on every device, and tap *Update now* when it is there. Under [My reports], *Ready for no signal* has a "
      + "check for everything but the schedule. Only iPhones and iPads need the app on the home screen.",
    "Set the automatic lock of every device to five minutes or more, so that no screen goes dark during a match.",
    "Write into [Setup, Scouts] who watches which robot, and every phone opens on its robot. Results do not tell scouts who has written a "
      + "report. That is a courtesy and no secret, because every phone has this plan.",
    "Print blank sheets in [Setup, Forms and screens], in case devices fail. Pack them with pens, chargers and power banks.",
    "Your own Wi-Fi or hotspot is against the rules at an event. A cable that gives a tablet the signal of a phone is not (rules of 2026).",
  ],
  "In the morning": [
    "The schedule comes half an hour before the first match at the latest, and not always on the day before. The server looks for it every "
      + "five minutes. *Refresh now* in [Setup, Event] looks at once, and *Change by hand* takes one that you paste or type.",
    "Then take each device without mobile data to a signal, until it shows the first match. [Setup, Phones and admins] says which lack it.",
    "No time for that? Scouts tap *Different match or robot* and type match and team, or they write on the blank sheets.",
    "Compare some matches with the printed schedule. Does every phone show the right robot?",
  ],
  "During the day": [
    "Look at the event board under [Results] now and then. Every square is a report: tap it to read where it is and what to do. Tap a "
      + "match to see its six robots.",
    "[Setup] says on top what else needs you, such as a silent device or a report that needs a look.",
    "A number looks wrong? Open the report from its square, or with *All reports* in [Setup, Reports and tables], and correct it.",
    "A report is missing for good? Watch the video of the match, tap the square and then *Fill it in*.",
    "In every longer break, take devices without mobile data to a signal. [Pits] shows which teams nobody has looked at yet.",
  ],
  "When scouts change": [
    "Write the new names into [Setup, Scouts]. Phones with signal open on their new robot within five minutes.",
    "A shared tablet needs no signal for that. The last scout saves the open report. The next one taps the robot with their name on the "
      + "first screen and says yes. *Change* shows the six robots when they are not there. If the tablet has an old plan, *Change name* "
      + "under [My reports] comes first.",
  ],
  "Before alliances are picked": [
    "Begin an hour before, because there may be only minutes between the last match and the first pick. Take every device to a signal "
      + "until it says *All sent*, and put right what the event board and the top of [Setup] name.",
    "Under [Results], tap a title to sort the table of all teams, or a team to see its page. Teams with fewer than 3 matches stand last.",
    "Take a phone to the field. It has the results without signal too, and says how old they are. A laptop has no internet there.",
    "For a pick list of your own, save the *Files for a spreadsheet* in [Setup, Reports and tables].",
    "Do you scout the playoffs too? Their schedule comes after the picks. Take devices without mobile data to a signal for it once more.",
  ],
  "In the evening": [
    "Open the app with signal on every device until it says *All sent*. If it says 1 not finished, finish that report under [My reports].",
    "[Setup, Phones and admins] says when every device was last seen. That should be this evening, with nothing waiting.",
    "Correct the reports that need a look, and charge every device. Type in the sheets of the day, see The phones cannot be used at all.",
  ],
  "After the event": [
    "Wait for *All sent* on every device once more. Nobody has to delete anything: old reports go by themselves later.",
    "Save all tables in [Setup, Reports and tables].",
    "Tap *Make a new code* in [Setup, Scouts]. Joined devices stay joined, so remove unknown ones in [Setup, Phones and admins].",
    "Choose the next event or the practice event in [Setup, Event], so that no report goes into this one any more.",
  ],
  "Change a form": [
    "Tap *Edit* in [Setup, Forms and screens], and then a question to change it. Every change is saved at once, but no scout sees it "
      + "before you tap *Publish*. *Try it* fills in the form without saving anything.",
    "Publish says what happens to saved answers, and reports on every version count. At an event, publish between two matches: phones with "
      + "signal have the new version within five minutes. Sheets have to be printed again.",
    "*History* has every version. Go back to one, and publish it. *Take off the phones* puts away what nobody needs, and its reports stay.",
    "Result screens and the look change in the same way. On the page of a team, a new question stands under *Everything else* by itself.",
  ],
};

/** What people see when something is wrong, and what helps. */
export const TROUBLE: Record<string, string> = {
  "No signal, or 3 waiting": "Go on scouting. Everything is stored. Later open the app where there is signal, and wait for *All sent*.",
  "Join again to send": "Open [My reports] on that phone and type the team code. Nothing is lost.",
  "1 needs attention": "[My reports] says what to do, for example to take a photo again.",
  "1 not finished": "Somebody has begun a report on that phone and not saved it. Save it under [My reports], or throw it away.",
  "A report has a wrong robot, scout or answer":
    "Its scout opens it under [My reports] and taps *Correct this report*. A tap on the big number changes match and robot, and the scout "
      + "stands below the last page. An admin can correct every report in [Setup, Reports and tables].",
  "A robot did not come to its match": "Go to the last page of the form and tap *It did not play*.",
  "A match is played again":
    "Each of its scouts opens the first report under [My reports], taps *Take it back* and starts a new one with *Different match or robot*. "
      + "Otherwise the counts go on from the first time.",
  "A report should not count": "Its scout opens it under [My reports] and taps *Take it back*. An admin taps *Leave this report out*.",
  "Two scouts have reported the same robot":
    "They count as one match, and the event board names them. Is one about another robot? Correct it.",
  "Reports are in the wrong event":
    "Their device had no signal when the event changed. Tap the line about them on top of [Setup], and move all of them with one button. "
      + "Then the event board says which ones have a wrong team number or alliance.",
  "Matches are missing or wrong": "*Refresh now* in [Setup, Event] gets them again. *Change by hand* puts single ones right.",
  "A form has a mistake": "Correct it and publish it again, or go back to the version before under *History*. Reports on both count.",
  "Something has to be changed on a shared tablet": "*Make it an admin* in [Setup, Phones and admins] gives it the rights for two hours.",
  "A phone says that the app needs an update":
    "Go on scouting. The update comes by itself, and then *Update now* stands on the first screen. When the server went back to an older "
      + "version, the words can stay for a while, and nobody has to do anything.",
  "The app looks broken on one phone": "Close it and open it again. Never delete the app or its data, or you delete what is not sent.",
  "A phone is lost or broken":
    "What it has sent is safe, and the event board says what is missing. Remove it in [Setup, Phones and admins], and go on with another one "
      + "or a sheet.",
  "The phones cannot be used at all":
    "Write on the printed sheets, on every sheet the name of its scout. Somebody types them in later, one scout after the other: "
      + "*Change name* under [My reports], and then *Different match or robot* for each sheet. The counts can be typed on the last page. At "
      + "the end the phone gets the name of its own scout again.",
  "The server does not answer, or its disk is full":
    "Tell the person who looks after it. Phones go on without the server for the whole event. Nobody puts a backup back because something "
      + "looks odd: every report is still on the phone that made it.",
};
