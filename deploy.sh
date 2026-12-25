#!/usr/bin/env bash
# Puts a release on this server, or goes back to the one before.
#
#   ./deploy.sh 2027.3   builds the release with this git tag, saves the database, tries the release beside the running one,
#                        and switches when it is healthy. When it is not, the running one goes on.
#   ./deploy.sh --back   returns to the release before
#   ./deploy.sh          says what is running
#
# Docker keeps three images, and their names are all there is to remember. "current" is what runs, also after the server was
# started again. "before" is the release it has replaced. "next" is the one that is being tried.
set -euo pipefail
umask 022 # a dump has to be readable in the container of the app; nobody else gets into the folder data

log=data/deploy.log # everything Docker says; only sentences go to the terminal
project=            # stands in front of the names of all images and volumes, from compose.yaml
folder=             # where the files of a release lie while it is built
trying=             # "yes" while a release runs beside the current one

say() {
  printf '> %s\n' "$*" >> "$log" || true # the ">" tells our sentences from what Docker says
  printf '%s\n' "$*" || true # the work goes on when the terminal is gone
}

stop() {
  say "$*"
  exit 1
}

quietly() { "$@" < /dev/null >> "$log" 2>&1; }

# The same in a process group of its own. Ctrl+C and the end of a connection go to everything in the group of this script,
# and Docker listens to them also when this script does not.
undisturbed() {
  set -m
  quietly "$@" &
  set +m
  wait $!
}

# ---------- images ----------

# The id of the image with this name, or nothing. Fails only when Docker does not answer.
image() { docker image ls --quiet --no-trunc "$project:$1"; }

# What build wrote on the image $1: the git tag, and the exact state of the files.
labels() {
  [ -z "$1" ] || docker image inspect --format '{{index .Config.Labels "scouting.release"}} {{index .Config.Labels "scouting.commit"}}' "$1"
}

forget() { [ -z "$(image "$1")" ] || docker image rm "$project:$1"; }

# $1 is what runs and $2 the release before it. Both can be missing. "before" comes first, so --back also works
# when the power goes off between the two.
name_images() {
  if [ -n "$2" ]; then docker tag "$2" "$project:before"; else forget before; fi &&
  if [ -n "$1" ]; then docker tag "$1" "$project:current"; else forget current; fi
}

# ---------- containers ----------

# Starts "app" or "next" from its image and waits until it is healthy.
start() { docker compose --profile next up --detach --no-deps --force-recreate --wait --wait-timeout 120 "$1"; }

# Shows the last $1 lines that Docker said, and the last words of the container $2. 25 lines, because Node says the reason first and
# then where in the code it was. Docker puts codes for the terminal in between, and they go.
explain() {
  local words
  words=$(tail -n "$1" "$log" | grep -v '^>' || true
    [ -z "${2-}" ] || docker compose --profile next logs --no-log-prefix --tail 25 "$2" 2>&1 || true)
  [ -z "$words" ] || say "$(sed $'s/\x1b\\[[0-9;]*[A-Za-z]//g; s/^/  /' <<< "$words")"
}

# The release in the container that runs now, or nothing.
running() {
  local container
  container=$(docker compose ps --quiet --status running app) || return 0
  [ -z "$container" ] || docker inspect --format '{{index .Config.Labels "scouting.release"}}' "$container" || true
}

# ---------- what is here ----------

look_around() {
  local problem missing config
  mkdir -p data && chmod 700 data && touch "$log" ||
    stop "This user cannot write in the folder data. Use the one that made this folder, and no sudo."
  docker compose version > /dev/null 2>&1 || stop "Docker with its compose plugin is not installed here. README.md says how to get it."
  docker_folder=$(docker info --format '{{.DockerRootDir}}' 2>&1) || stop "Docker does not answer. It says: $docker_folder"
  if ! problem=$(docker compose config --quiet 2>&1); then
    missing=$(grep -o 'Set [A-Z_]* in \.env' <<< "$problem" | sort -u) || true
    stop "The settings are not complete. ${missing:-$problem}"
  fi
  config=$(docker compose config 2>> "$log") || stop "Docker cannot read compose.yaml. The reason stands at the end of $log."
  project=$(sed -n 's/^name: //p' <<< "$config") # never print all of it, because the passwords stand there too
  address=$(sed -n '/^ *PUBLIC_URL: / { s///p; q; }' <<< "$config")
}

# Everything about an image stays empty when there is none.
read_images() {
  local about_current about_before
  current=$(image current) && about_current=$(labels "$current") && before=$(image before) && about_before=$(labels "$before") ||
    stop "Docker does not say which releases are here. Nothing was changed."
  read -r current_release current_commit <<< "$about_current"
  read -r way_back before_commit <<< "$about_before"
  [ "$before_commit" != "$current_commit" ] || way_back= # after --back both names stand for the same release
}

# What to say when a new release was tried and did not work.
who_goes_on() { if [ -n "$current" ]; then echo "$current_release goes on running."; else echo "No release is running yet."; fi; }

# $1 is the release that runs and $2 the one before it. Both can be missing.
tell() {
  if [ -n "$1" ]; then say "$1 is running."; else say "No release is running."; fi
  [ -z "$2" ] || say "The release before is $2. To return to it: ./deploy.sh --back"
}

# ---------- the steps ----------

# A full disk would also stop the database of the release that runs.
enough_space() {
  local free
  free=$(df -Pk "$docker_folder" 2> /dev/null | awk 'NR == 2 { print int($4 / 1000000) }') || true
  [ -z "$free" ] || [ "$free" -ge 3 ] ||
    stop "Only $free GB are free on this server, and a release needs 3. README.md says how to make room."
}

# Only what git has under the tag gets into the image, and nothing else that lies in this folder.
build() {
  release=$1
  commit=$(git rev-parse --verify --quiet "refs/tags/$release^{commit}") ||
    stop "There is no release $release here. Get the newest ones with: git fetch --tags"
  git -c core.fileMode=false diff --quiet "$commit" -- compose.yaml deploy.sh ||
    stop "compose.yaml or deploy.sh in this folder are not the ones of $release. Run this first: git checkout $release"
  enough_space
  say "Building $release from its git tag. The first time this takes some minutes."
  folder=$(mktemp -d)
  git archive "$commit" | tar -x -C "$folder" || stop "git did not hand out all files of $release. Nothing was changed."
  if ! quietly docker build --pull --tag "$project:next" --build-arg "RELEASE=$release" \
    --label "scouting.release=$release" --label "scouting.commit=$commit" "$folder"; then
    explain 15
    stop "$release could not be built. Nothing was changed. The whole story stands in $log."
  fi
}

# A database that runs is left alone, also when its settings have changed, because the running release needs it.
# One that does not run gets the settings from .env, for example another port when the first one was taken.
start_database() {
  [ -n "$current" ] || say "Getting and starting the database."
  quietly docker volume create "${project}_db" && quietly docker volume create "${project}_data" ||
    stop "Docker could not make the volumes for the data. The reason stands at the end of $log."
  [ -z "$(docker compose ps --quiet --status running db)" ] || return 0
  if ! quietly docker compose up --detach --wait db; then
    explain 5 db
    stop "The database does not start. Nothing was changed."
  fi
}

# The dump has the release in its name, so the nightly backup never takes its place.
save_database() {
  local has_data dump
  has_data=$(docker compose exec -T db psql --username=scouting --tuples-only --no-align \
    --command="select to_regnamespace('app') is not null" < /dev/null 2>> "$log") || true
  case $has_data in
    t) ;;
    f) return ;; # a new server
    *) stop "The database does not answer. Nothing was changed. The reason stands at the end of $log." ;;
  esac
  dump=data/$(date +%F-%H%M)-before-$release.dump
  say "Saving the database in $dump."
  if ! docker compose exec -T db pg_dump --username=scouting --format=custom --schema=app --no-owner --no-acl scouting \
    < /dev/null > "$dump" 2>> "$log" || [ "$(head -c 5 "$dump")" != PGDMP ]; then
    rm -f "$dump"
    stop "The database could not be saved. Nothing was changed. The reason stands at the end of $log."
  fi
}

try_next() {
  say "Trying $release${current:+ beside the running release}."
  trying=yes
  if ! quietly start next; then
    explain 5 next
    stop "$release does not get healthy. $(who_goes_on)"
  fi
  quietly docker compose --profile next rm --stop --force next && trying= || true
}

# Puts "next" in the place of "current". $1 is the image of the release that is "before" from then on.
switch() {
  local next
  trap '' HUP INT TERM PIPE # from here on this script goes on to its end, whatever happens to the terminal
  next=$(image next) && [ -n "$next" ] || stop "Docker does not answer any more. $(who_goes_on)"
  say "$release is healthy. Switching takes a few seconds. Phones keep everything until then."
  if ! undisturbed name_images "$next" "$1"; then
    undisturbed name_images "$current" "$before" || true
    stop "Docker could not give the images their new names. $(who_goes_on)"
  fi
  undisturbed start app || go_back
}

go_back() {
  explain 5 app
  if [ -z "$current" ]; then
    undisturbed docker compose rm --stop --force app || true
    undisturbed name_images "" "" || true
    stop "$release does not get healthy in its place. $(who_goes_on)"
  fi
  say "$release does not get healthy in its place. Going back to $current_release."
  for _ in 1 2 3; do
    if undisturbed name_images "$current" "$before" && undisturbed start app; then
      stop "$current_release is running again. Everything that was sent is still there."
    fi
    sleep 5
  done
  explain 5 app
  stop "$current_release did not start again either, so NO release is running now. Phones keep everything they hold.
When the reason above is gone, start it with: docker compose up --detach app"
}

# Only when .env turns it on. It is made again when its address has changed.
start_proxy() {
  local parts
  parts=$(docker compose config --services 2>> "$log") || true
  grep --quiet --line-regexp proxy <<< "$parts" || return 0
  quietly docker compose up --detach --no-deps proxy || say "The proxy did not start. The reason stands at the end of $log."
}

# The app runs. Whether phones can reach it depends on the name, the certificate and the proxy as well.
check_address() {
  local ask='fetch(new URL("/health", process.env.PUBLIC_URL), { signal: AbortSignal.timeout(10000) })
    .then(r => r.json()).then(h => process.exit(h.ok ? 0 : 1)).catch(() => process.exit(1))'
  for _ in 1 2 3 4 5 6; do
    if quietly docker compose exec -T app node --eval "$ask"; then
      say "$address answers."
      return
    fi
    sleep 5 # the first certificate of a new proxy takes a moment
  done
  say "But $address does not answer from here. README.md says what to check."
}

clean_up() {
  local code=$?
  trap '' HUP INT TERM PIPE
  [ -z "$trying" ] || undisturbed docker compose --profile next rm --stop --force next || true
  undisturbed docker image rm "$project:next" || true
  [ -z "$folder" ] || rm -rf "$folder"
  exit "$code"
}

# ---------- start ----------

# The lines about the three ways to call this, from the top of this file.
show_help() {
  sed -n 's/^#   //p' deploy.sh
  exit 1
}

main() {
  local wish=${1-}
  cd "$(dirname "${BASH_SOURCE[0]}")"
  [ $# -le 1 ] || show_help
  case $wish in
    "" | --back) ;;
    [!A-Za-z0-9]* | *[!A-Za-z0-9._-]*) show_help ;; # not the name of a release
  esac
  look_around
  if [ -z "$wish" ]; then
    read_images
    tell "$(running)" "$way_back"
    exit
  fi
  if command -v flock > /dev/null; then
    exec 9< deploy.sh
    flock --nonblock 9 || stop "Somebody else is putting a release on this server right now. Try again in some minutes."
  fi
  read_images
  printf '\n> %s ./deploy.sh %s\n' "$(date '+%F %H:%M')" "$wish" >> "$log"
  trap clean_up EXIT

  if [ "$wish" = --back ]; then
    [ -n "$way_back" ] || stop "There is no release before this one here. For any other release run ./deploy.sh with its name."
    release=$way_back
    quietly docker tag "$before" "$project:next" || stop "Docker does not answer any more. Nothing was changed."
    try_next
    switch "$before"
    way_back=
  else
    build "$wish"
    start_database
    save_database
    try_next
    if [ "$commit" = "$current_commit" ]; then
      switch "$before" # the same release with new settings
    else
      switch "$current"
      way_back=$current_release
    fi
  fi

  start_proxy
  quietly docker image prune --force --filter label=scouting.release || true
  tell "$release" "$way_back"
  check_address
}

main "$@"; exit # on one line: bash has read everything by now, so a git checkout may change this file while it runs
