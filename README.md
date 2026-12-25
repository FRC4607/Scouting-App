# Scouting

This is the scouting app of an FRC robotics team. Scouts fill in forms about robots on their phones, during matches and in the pits.
The app works without signal. Every answer is stored on the phone first and is sent when there is signal.
Admins change the forms, the result screens and the look in the app itself. They load events and correct reports. The results stand on
screens that every scout can read, also without signal, and in tables for other programs.

It is one project: a web app for phones, tablets and laptops, and one server that hands it out and collects the reports.
This page is the only document. It has four parts:

1. [Work on the app](#work-on-the-app): start it on a laptop, how the code is organized, add a widget
2. [Run the server](#run-the-server): first setup, releases, admins, backup, tables for other programs
3. [Use it at an event](#use-it-at-an-event): what to check before, printed sheets, what to do when something is wrong
4. [Credits and license](#credits-and-license)

## Work on the app

You need [Node](https://nodejs.org) 26.15 or newer and git. The tests also need Google Chrome.

```sh
git clone ADDRESS-OF-THIS-REPOSITORY scouting
cd scouting && npm install
npm run dev
```

Open the address that the terminal shows. The team code is DEMO-DEMO. The admin link below it works once and opens Setup too.
Every start prints a new one.

Only your laptop can open it. To see it as on a phone, press F12 in Chrome and then the button with the small phone.
When another program has the port, set another one: `PORT=5174 npm run dev`, or in PowerShell `$env:PORT=5174; npm run dev`.

You get a made-up event that is going on right now. When you save a file, the change shows at once, also in the code of the server.
All of it lies in the folder `data/dev`. Stop the server and delete that folder to begin again. With the address of an empty database in
`DEV_DATABASE_URL`, development uses a real PostgreSQL instead.
Development never touches the real server. It ignores its address and its passwords, even when they are set on your laptop.

| Command | What it does |
| --- | --- |
| `npm run dev` | runs the whole app with the made-up event |
| `npm test` | runs all tests. It takes some minutes |
| `npm run check` | types, tests and build. Run it before you push. GitHub runs it on every push |
| `npm run build` | makes the files for the real server, in `dist` |
| `npm start` | runs what was built. Only the real server needs it |

`npm start` needs two settings: `DATABASE_URL`, such as `postgres://user:password@localhost:5432/name`, and `PUBLIC_URL`, the address people open.
They can stand in a file `.env` in this folder. On the real server `compose.yaml` sets them. To try the app without signal on a laptop,
build it and start it this way. The development version is never stored on the phone.

One test file alone: `node --test test/shared/form.test.ts`. The best one to begin with is `test/whole/morning.test.ts`. It plays the morning of an
event with one laptop and six phones, from the first start of the server to the tables, and it reads like a story.
On Windows the longest tests of `deploy.sh` are left out. GitHub runs all of them.

GitHub does two things more. It runs the tests of the server on a real PostgreSQL too. On a laptop that happens when `TEST_DATABASE_URL` holds the
address of one, such as `postgres://postgres:password@localhost:5432/postgres`. And it puts a release on a server with the real Docker.
`bash test/ops/real-docker.sh` does the same on any computer with Docker.

### How the code is organized

| Folder | What is in it |
| --- | --- |
| `src/shared` | what phones and server have in common: rules for forms, answers and matches. `types.ts` says what a form and a report look like, `api.ts` what goes over the network, `draft.ts` what a change in the editor is, and `results.ts` what the numbers of a team mean |
| `src/widgets` | the parts of a form, and in the folder `results` the tiles of result screens. Each one is two files with the same name: the `.ts` file says what it is and what can be set, the `.vue` file draws it. `index.ts` lists them |
| `src/app` | what runs on the phone. `App.vue` says which screen belongs to which address |
| `src/app/scout`, `fill`, `join`, `pits`, `results`, `mine`, `print` | the screens, one folder for each. `scout` is the first one, `fill` the open form |
| `src/app/setup`, `editor`, `reports` | the screens for admins: everything about an event, the editor for forms, result screens and the look, and corrections |
| `src/app/common` | what at least two screens use |
| `src/app/form` | how a form is drawn: a page of it, the bumper on top, the last look at the counts, and Undo. `PageView.vue` draws result screens and the canvas of the editor too |
| `src/app/phone` | what works behind the screens. `store.ts` stores, `queue.ts` keeps and saves reports, `sending.ts` sends them |
| `src/app/style` | colors, letters and icons |
| `src/server` | the server. `main.ts` starts it. `routes.ts` puts all addresses together: `phones.ts` has those of the phones, `admin.ts` those of Setup, `tables.ts` the files for spreadsheets. `cli.ts` has the commands for the terminal |
| `src/server/db` | everything that talks to the database. `steps.ts` builds the app's own tables, `publish.ts` takes a new version of a form, `views.ts` makes the tables for other programs |
| `src/server/backup` | the backup of every night, the second machine, and putting a backup back |
| `src/server/start` | the first forms and result screens, and the look of the app |
| `public` | icons, and `sw.js`, which keeps the app on the phone |
| `test` | the tests, in folders like those in `src`. What they share is in `test/help` |

The way of a report: every tap is stored on the phone at once. Save closes the report. The phone sends it, and the server answers with a
receipt. Only then does the phone say that it is sent. It keeps its copy until the event is over and a backup has it.

The way of a photo: `src/widgets/photo.vue` takes it, and `src/app/phone/photos.ts` makes it smaller and stores it on the phone. It is sent
after the reports. `src/server/files.ts` writes it into the folder `photos` of the server.

The way of a change: the editor never sends a whole form. Every change is one small edit that names its parts by their ids, and one row on the
server. So two admins can work on one form at the same time, and what was changed without signal is sent later. A draft is the live version with
all of these edits on top, see `src/shared/draft.ts`.

The way of a form: Publish sends the form as the admin has seen it. `src/server/db/publish.ts` checks all of it again and stores it as a new
version. Every new question gets its column there. Right after that, `views.ts` brings the tables for other programs up to date. Phones with
signal have the new version within five minutes. A report that is open is finished on the version it was started with. Result screens and the
look go the same way.

The way of a number: every phone gets all reports of the event, and `src/app/results/data.ts` keeps them. `src/shared/results.ts` works out on
the phone what they say about a team. A tile only draws it. Corrections of admins lie beside a report, and the server works them in.

### Rules that must not be broken

Most of them come from faults that showed up in trials. The tests watch them.

1. **An id never changes and is never used again.** That goes for questions and options, and for the type of a widget. Answers hang on them.
   The words on the screen may change at any time.
2. **A published form never changes.** A change is a new version. Reports on old versions are accepted for ever.
3. **Four answers are four different things.** A missing key was not asked. `null` was left empty. `"na"` is the extra button, such as
   No defense. `0` is a real zero.
4. **The server refuses nothing that a scout sends.** An answer that does not fit is stored and marked.
5. **The phone says "sent" only when the server has confirmed exactly that report.** It never deletes what is not sent. And what somebody has
   begun and not saved is named, on the phone and in Setup.
6. **The database only grows.** Add a new step at the end of `src/server/db/steps.ts`, and never edit an old one. The release before has to work on the
   new database, or there is no way back. The same holds for the storage of the phone in `src/app/phone/store.ts`.
7. **Only `src/server/db` has SQL, and only `src/app/phone/store.ts` uses the storage of the phone.**
8. **Secrets stand only in `.env` on the server.** Never in git, in the app or in a log. A new setting goes into `src/server/config.ts`,
   `compose.yaml` and `.env.example`. A test compares them.
9. **Everything can be read and hit.** Text has at least 13 px and buttons at least 44 px, in every look. Everything works with the keyboard and at a
   width of 320 px. `test/help/measure.ts` measures a page.
10. **A new rule comes with a test that fails without it.**

### Change a form

This needs no code and no release. On the Setup screen, under Forms and screens, tap Edit. What you see is the form as scouts will see it.

- Tap a question to change it. The panel has everything that can be set. Add, move, copy and remove questions and pages.
- Every change is saved at once as a draft. Scouts see nothing of it. Undo takes back one step, and Try it fills in the form without saving.
- Publish lists what the change does to answers that are saved already, and asks whether new words still mean the same. What you write there as
  "What did you change?" stands on the first screen of every phone for a day.
- History has all versions. Go back to one of them, and publish that. A form can also be saved as a file there, and a file can be opened.
- A form that nobody needs is taken off the phones in Setup, and can be put back. Its reports and its table stay.

Result screens and the look are changed in the same way. A question that is new on a form shows up under Everything else on the screen about a
team by itself. Give it a tile of its own when it matters.

### Add a widget

A new widget takes two files and one name in a list. This one is a scale from 1 to 10.

1. Say what it is, in `src/widgets/scale.ts`:

```ts
import { defineWidget } from "./widget.ts";

export default defineWidget({
  type: "scale",
  name: "Scale",
  hint: "1 to 10, or up to another number",
  icon: "bars",
  kind: "number",
  on: ["form"],
  minWidth: 260,
  settings: [{ id: "most", label: "Highest number", is: "number", start: 10, min: 2, max: 10, effect: "fixed" }],
  sample: () => 2,
  check: (n, item) => (Number.isInteger(n) && n >= 1 && n <= item.set.most ? null : "Must be 1 to " + item.set.most),
});
```

2. Draw it, in `src/widgets/scale.vue`:

```vue
<script setup lang="ts">
// Numbers from 1 to the highest one. The second tap on the same number empties the question again.
import type { Item } from "../shared/types.ts";

const { item } = defineProps<{ item: Item }>();
const answer = defineModel<number | null>({ required: true });

function pick(n: number) {
  answer.value = answer.value === n ? null : n;
}
</script>

<template>
  <div class="numbers">
    <button
      v-for="n in item.set.most" :key="n" type="button" class="key" :aria-label="n + ', ' + item.label"
      :aria-pressed="answer === n" @click="pick(n)"
    >
      {{ n }}
    </button>
  </div>
</template>

<style scoped>
.numbers { display: grid; grid-template-columns: repeat(auto-fill, minmax(3em, 1fr)); gap: 6px; }
.key { padding: 0; }
</style>
```

3. Put it in the list, in `src/widgets/index.ts`. The editor offers the widgets in this order:

```ts
import scale from "./scale.ts";

const all = [
  counter, rating, scale, yesno, choice, number, text, photo, ranking,
  // and so on
];
```

4. Try it. Run `npm run dev`, open the match form in the editor and add a Scale.

5. Let the tests try it. They measure it in every look and size, press it, and check what it stores. For that, add a question to the form
   `every` in `test/help/samples.ts`, and one of its buttons, `"4, Scale"`, to the list `presses` in `test/widgets/answers.test.ts`:

```ts
question("scale", "Scale", { most: 7 }),
```

6. Run `npm run check`. To see all widgets in every state, run `npx vite` and open `/test/help/widgets/page/index.html` there.

`kind` decides what is stored, which column the tables get and how it is printed. The kinds stand in `src/shared/types.ts`.
`effect` says what changing a setting does to reports that are saved already. `fixed` means that nobody can change it after the first publish.
`src/widgets/widget.ts` explains all of it.

A tile of a result screen is a widget too. Its two files lie in `src/widgets/results`, `kind` is `null`, and `on` says where it can stand: `"team"` for
screens about one team, `"event"` for those about all. Its drawing gets everything from `inject(ON_PAGE)`, see `src/app/results/onPage.ts`, and
takes numbers and the words about them from `src/shared/results.ts`. The shortest one to begin with is `stat`. The test
`test/results/tiles.test.ts` finds a new tile by itself.

Put the new release on the server first, and publish the form after that. A phone with an older app keeps the last version it can draw until
somebody taps Update now on its Scout screen.

## Run the server

The server is one Linux machine with Docker. It runs the app and its database, PostgreSQL. Everything secret stands in one file, `.env`.
Everything that must not get lost lies in two Docker volumes, `scouting_db` and `scouting_data`.

Never type `docker volume rm`, `docker volume prune` or `docker system prune --all` on this server. The first two can delete all data,
and the last one deletes the release before, so there is no way back any more.

### First setup

You need a server with about 10 GB of free space, a login that may use `sudo`, and a name such as `scouting.example.org` that points to it.
Two people should have the login.

1. Install Docker as [docs.docker.com/engine/install](https://docs.docker.com/engine/install/) says. Let your user use it, then sign out and in again.
   The second line must answer with a version.

   ```sh
   sudo usermod -aG docker $USER
   docker compose version
   ```

2. Get the code. For a private repository, first give the server a key of its own: on GitHub under Settings, Deploy keys, read only.

   ```sh
   git clone ADDRESS-OF-THIS-REPOSITORY scouting
   cd scouting
   ```

3. Make the settings. The third line makes a password. Put it into `.env` as `DB_PASSWORD`. The file explains all the others. When another program
   on this server uses port 8080 or 5432 already, set `APP_PORT` or `TOOLS_PORT` too.

   ```sh
   cp .env.example .env
   chmod 600 .env
   openssl rand -hex 24
   nano .env
   ```

   Keep a copy of `.env` in the password manager of the team. A new server needs it to get to the backups.

4. Set up the [proxy](#proxy).

5. Put the first release in. `git tag` lists them. If there is none yet, [make one](#a-release-and-the-way-back) on a laptop.
   What git says about a "detached HEAD" is fine here.

   ```sh
   git checkout 2027.1
   ./deploy.sh 2027.1
   ```

   At the end it says whether the address answers.

6. Make yourself an admin. The command prints a personal link. Open it on your own phone or laptop.

   ```sh
   docker compose exec app node src/server/cli.ts admin Sam
   ```

7. Connect the [second machine](#backup) and make the first backup.

8. Restart the server once with `sudo reboot`. The app has to come back by itself.

### Proxy

The app listens only inside the server, on `127.0.0.1:8080`. A proxy in front of it adds https. Without https phones cannot work without signal.

**There is no proxy yet.** Put `COMPOSE_PROFILES=proxy` into `.env`. Then Caddy runs beside the app and gets the certificate by itself.
Ports 80 and 443 have to be free on the server and open in its firewall.

**There is one.** Let it send everything for the new name to `http://127.0.0.1:8080`. For nginx:

```nginx
server {
  listen 443 ssl;
  server_name scouting.example.org;
  ssl_certificate /etc/letsencrypt/live/scouting.example.org/fullchain.pem;
  ssl_certificate_key /etc/letsencrypt/live/scouting.example.org/privkey.pem;

  client_max_body_size 10m; # photos
  location / {
    proxy_pass http://127.0.0.1:8080;
    proxy_set_header Host $host;
  }
}
```

With any other proxy the same rules hold. It lets uploads of 10 MB through. It passes the name of the host on. It shows no sign-in page of its
own. It changes no file: phones compare every file with its fingerprint, so switch off everything that shrinks or improves pages. Compressing
is fine.

**The proxy runs in Docker itself.** Then it cannot reach `127.0.0.1` of the server. Make a file `compose.override.yaml` beside `compose.yaml`
with the name of the network of the proxy, and let the proxy send everything to `http://scouting-app-1:8080`:

```yaml
services:
  app:
    networks: [default, web]
networks:
  web:
    external: true
    name: NETWORK-OF-THE-PROXY
```

To check it, open `https://scouting.example.org/health` on a phone with mobile data. It must show `"ok":true` and the name of the release.
When it does not, look at these, one after the other: does `./deploy.sh` say that a release is running? Does the name point to this server?
Is the certificate valid? Does the proxy send this name to the right port?

### A release and the way back

A release is a git tag. Call it by the year and a number that goes up. On a laptop, push what is finished:

```sh
npm run check
git push
```

Wait for the green check on GitHub. Then give this state its name:

```sh
git tag 2027.3
git push origin 2027.3
```

On the server:

```sh
cd scouting
git fetch --tags
git checkout 2027.3
./deploy.sh 2027.3
```

The script says what it does. It builds the release from exactly this tag. It saves the database into the folder `data`. It starts the release
beside the running one. Only when that is healthy does it switch, which takes some seconds. When something goes wrong, the old release goes on or
comes back by itself. When `.env.example` has changed, compare it with your `.env` first.

The script knows whether the server is healthy, but not whether the app looks right. Open it on a phone afterwards.

Phones load the new version quietly. The Scout screen offers it, and nobody is interrupted in the middle of a form.

To return to the release before:

```sh
./deploy.sh --back
```

The data stays as it is, also what came in since. Any other release works too: `git checkout` and `./deploy.sh` with its name.

| Command | What it does |
| --- | --- |
| `./deploy.sh` | says which release is running |
| `docker compose ps` | lists the parts and whether they are healthy |
| `docker compose logs --tail 50 app` | shows the last words of the server |
| `docker compose up --detach` | starts what is not running |
| `docker compose exec app node src/server/cli.ts` | lists the commands of the server: admin, form, publish, event, backup, restore. |

After a change in `.env` run `./deploy.sh` again with the release that is running. It tries the new settings first, like a new release.

Every release takes the newest Node and Debian along. The server itself and PostgreSQL need an update now and then, but never during an event:

```sh
sudo apt update && sudo apt upgrade
docker compose pull db
docker compose up --detach db
```

### Admins

An admin link belongs to one person and one device. It works once, for three days. The first one comes from the terminal, see
[First setup](#first-setup). All others come from Setup, under Phones and admins. Have at least two admins.

On an iPhone, put the app on the home screen first. Copy the link, open the app there and paste it instead of the team code.

When a phone is lost or somebody leaves the team, remove the device in the same place. It is signed out at once. Whoever knows the team code
can join again, so make a new code when that must not happen.

The server writes down who has changed what. This shows the last 50 changes:

```sh
docker compose exec db psql --username=scouting --command="select at, who, what from app.log order by id desc limit 50"
```

### Backup

Every night at 3, and soon after a form was published, the server saves the database into a file. It keeps the files of 14 days.
Then it copies the file and all new photos to a second machine. Phones keep their reports until that has worked.

The second machine is a folder on a file server that speaks WebDAV, such as Nextcloud. Make an empty folder there. In Nextcloud also make an app
password, under Settings, Security. Fill in the three lines that begin with `BACKUP_` in `.env`, and run `./deploy.sh` with the release that
is running. Then try it:

```sh
docker compose exec app node src/server/cli.ts backup
```

It has to say "Saved, here and on the second machine." Setup shows under Safety when that worked last, and what went wrong.

### Put a backup back

On the same server, list the files and take one:

```sh
docker compose exec app ls /data/backups
docker compose exec app node src/server/cli.ts restore /data/backups/scouting-2027-03-13-1a2b3c4d.dump
```

The server saves what is there now into a file of its own first, and says its name. To undo the restore, restore that file.
Phones notice the change. They send again what the backup does not have, as long as it is still on them. Admins and joined phones stay as
they are. A form that was published after the backup comes back from the phones too, but it does not go live by itself. Some minutes later look
at Forms and screens in Setup: it says where a newer version is, and lists a whole form as one that is not on the phones.

A file that is not in the list goes in first. That is a file from the second machine, or one that `deploy.sh` made in the folder `data`:

```sh
docker compose cp data/2027-03-13-0810-before-2027.3.dump app:/tmp/
docker compose exec app node src/server/cli.ts restore /tmp/2027-03-13-0810-before-2027.3.dump
```

**When the whole server is lost**, do steps 1 to 5 of the [first setup](#first-setup) on a new one, with the copy of `.env`. Download the newest
file from the folder `backups` on the second machine and put it back as above. The photos come back from there by themselves. Then look at the
devices in Setup: a device that was removed after that backup is there again.

**When there is no backup at all**, begin with the first setup, and load or type the event again under the same key. Phones that join again
bring their reports. Those on the first forms are in the tables at once. A form that your team has changed since stands in Setup under Safety.
Download it there, begin a new form with that file in the editor and publish it. Then its reports are in the tables too.

**Rehearse this once before every season.** A backup that nobody has ever put back is only a hope.

1. Take another computer with Docker. On Windows use the terminal of WSL. Do steps 2 and 3 of the first setup there, with
   `PUBLIC_URL=http://localhost:8080` and the `BACKUP_` lines of the real server.
2. Run `git checkout` and `./deploy.sh` with the release of the real server.
3. Put the newest file from the second machine back. The command says how many reports it has, from when the last one is, and whether a photo
   is missing.
4. Make an admin link for yourself and open it on that computer. In Setup, under Tables, save the table of the last event and look at it.
5. Clean up. This is the one place where the volumes may go:

   ```sh
   docker compose down
   docker volume rm scouting_db scouting_data
   ```

The rehearsal cannot harm the real server. It leaves a small file of its own on the second machine. Its name ends with other letters than those
of the real server. Delete it.

### A password got out

| What | What to do |
| --- | --- |
| Team code | Setup, Scouts, Make a new code. Phones that joined stay joined. Remove devices nobody knows |
| Link to a table | Setup, Tables, Switch all links off |
| `TBA_KEY` | delete the key on thebluealliance.com, make a new one |
| `BACKUP_PASSWORD` | delete the app password in Nextcloud, make a new one |
| `TOOLS_PASSWORD` | choose a new one |
| `DB_PASSWORD` | tell the database first: `docker compose exec db psql --username=scouting --command="alter role scouting password 'NEW'"` |

The last four stand in `.env`. Put the new one in there and right after that run `./deploy.sh` with the release that is running.

### The disk is full

`df -h` shows how full it is, and `docker system df` what Docker needs. These two make room and delete nothing that is needed:

```sh
docker builder prune
docker image prune
```

In the folder `data`, old files that end with `.dump` can go too.

### Tableau, Excel and Python

Every form has a table with one row for each report: `match_reports`, `pit_reports`, `ranking_reports`. Practice events are not in it, nor
are reports that were taken back. A robot that did not play has no answers, only what the scout wrote about it.
New questions get new columns at the end, and no column ever goes away, so what you build on a table keeps working.

**A file.** Setup, Tables, Match as CSV. Tableau Public can only read files.

**A link.** In Setup, under Tables, make links for a spreadsheet. They need no sign-in and leave out the names of the scouts.
In Google Sheets write `=IMPORTDATA("the link")` into a cell. In Excel choose Data, From Web. In Python:

```python
import csv, io, urllib.request

link = "https://scouting.example.org/export/match.csv?event=2027ilch&key=..."
text = urllib.request.urlopen(link).read().decode("utf-8-sig")
for row in csv.DictReader(io.StringIO(text)):
    print(row["match"], row["team"], row["auto_cycles"])
```

**The database itself.** Set `TOOLS_PASSWORD` in `.env` and run `./deploy.sh` with the release that is running. The database is open only to the
server itself. From a laptop go through a tunnel, and leave it open while you work:

```sh
ssh -N -L 5432:localhost:5432 YOU@scouting.example.org
```

Then the server is `localhost`, the port 5432, the database `scouting` and the user `tools`. This user can read the tables and nothing else.
When `TOOLS_PORT` has another number, it stands behind `localhost:` in the command.
In Tableau choose Connect, To a Server, PostgreSQL. In Excel choose Data, Get Data, From Database, From PostgreSQL Database.

Without a tunnel it works only when `TOOLS_PORT` opens the port. Read what `.env.example` says about that first.

A program that keeps a table open can hold up a new column, or a new release. Setup and `deploy.sh` say so. Close the program then.

## Use it at an event

Scouts open the address on their phone, then type the team code and their first name. The code stands in Setup, under Scouts.
Phones know a scout only by this name, so two scouts called Avery need a letter more.
A new server begins with a practice event. Nothing that is saved in it counts, so everybody can try everything. Setup can switch back to it.
The real event is another one. Load it, or type it as a new event.

### Before the event

A week before:

- [ ] Setup says "Everything is in order", and the last copy on the second machine is from last night.
- [ ] The real event is active, with all teams and matches. Compare some matches with the official schedule. If The Blue Alliance does not know
      the event, type it by hand.
- [ ] The forms are published. Every scout has filled in one of each with the practice event.
- [ ] A backup was put back once this season, see [above](#put-a-backup-back).
- [ ] `df -h` on the server shows at least 5 GB free.
- [ ] Two people have the login of the server with them, and there are two admins.

The day before:

- [ ] From now on no new release. Only forms may still change.
- [ ] Every phone has opened the app with signal. Under My reports, This phone, everything in "Ready for no signal" has a check. On iPhones the
      app is on the home screen.
- [ ] Setup, Scouts says who watches which robot.
- [ ] The [printed sheets](#printed-sheets) are in the bag, with pens.
- [ ] Chargers and power banks are in the bag too.

Event rules forbid Wi-Fi and hotspots of your own. Phones use mobile data, or they wait until there is signal.

During the day, look at the event board under Results now and then. It says which reports are not in, and whose phone they are on.

In the evening of every day, open the app on every phone and wait for "All sent". When it says "1 not finished", somebody has begun a report on
that phone and never saved it. It stands under My reports. After that, look at Phones and admins in Setup. Every phone must have been seen this
evening, and nothing may wait on it. What a phone without signal holds, Setup cannot know.

### Printed sheets

They are for the day when phones do not work. On the Setup screen, under Forms and screens, choose Print sheets. They can be blank, or with match, team
and seat from the schedule on them. The sheets come from the live form, so print them again after you have published a change.

Write the name of the scout on every sheet. Later, somebody types them into the app. Sort them by scout first, and then by match. Before the
sheets of each scout, choose Change name under My reports, This phone, because every report gets the name the phone has at that moment. For one
sheet alone, change the scout below the last page of the form. Then choose Different match or robot on the Scout screen for each sheet, and go
to the last page. The counts can be typed there.

### When something is wrong

| What you see | What to do |
| --- | --- |
| No signal, or reports are waiting | Go on scouting. Later open the app where there is signal, and leave it open until it says "All sent" |
| Join again to send | Open My reports and type the team code. Nothing is lost |
| Needs attention | Open My reports. It says what to do, for example take a photo again |
| 1 not finished | Open My reports. Continue the report and save it, or throw it away |
| Wrong robot, scout or answer in a report | Open it under My reports, correct it and save. It is sent again |
| A robot did not come to its match | Go to the last page of the form. Below it stands It did not play |
| A report should not count, for example because it was only a try | Open it under My reports and tap Take it back |
| Reports went to the event before, because a phone had missed the new one | Open the app where there is signal. Then correct each report: tap the match on top and choose the event |
| The app looks broken on one phone | Close it and open it again. Never delete the app or its data: that also deletes what is not sent |
| Somebody else takes over a phone | Tap Change beside the robot, and then the robot with the new name on it. Or My reports, This phone, Change name. That needs no signal and no team code |
| A phone is lost or broken | What it has sent is safe. Remove it in Setup. Use the printed sheet or another phone |
| A form has a mistake | [Correct it](#change-a-form) and publish it again, or go back to the version before under History. Reports on all versions count |
| A report is wrong, and its scout is not there | An admin opens Reports and corrects it. What the scout has entered is kept |
| Two scouts have watched the same robot | An admin opens Reports and leaves one of the two out. The event board under Results names them |
| Somebody has to change something on a shared tablet | Setup, Phones and admins: make it an admin for two hours |
| Matches are missing or wrong | Setup, Event, Refresh now. Or Change by hand |
| Something is wrong since a new release | On the server: `./deploy.sh --back` |
| The server does not answer | Phones go on without it for the whole event. See below |

When the server does not answer, sign in to it and go to the folder `scouting`:

1. `docker compose ps` shows what is running. `docker compose up --detach` starts what is not.
2. `docker compose logs --tail 50 app` says in a sentence what is wrong. The same with `db` for the database and `proxy` for the proxy.
3. `df -h` shows whether the [disk is full](#the-disk-is-full).
4. When the app runs and only the address does not answer, it is the [proxy](#proxy).

Do not restore a backup at an event because something looks odd. Every report is still on the phone that made it.

## Credits and license

This app began as Black Hawks Scouting. It is under the MIT license, see [LICENSE.txt](LICENSE.txt).
Teams and schedules come from [The Blue Alliance](https://www.thebluealliance.com).
The fonts are Atkinson Hyperlegible Next and Saira. Both are under the SIL Open Font License, see
[src/app/style/fonts/LICENSE.txt](src/app/style/fonts/LICENSE.txt).
