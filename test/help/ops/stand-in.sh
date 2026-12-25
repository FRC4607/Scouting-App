#!/bin/bash
# Stands in for docker and for git, for the tests of deploy.sh. It knows the commands deploy.sh needs and no other.
# All it knows are small files in the folder $WORLD:
#   images/2027.1   the line "release=2027.1 commit=... mood=good". An image can be "good", "sick" (never healthy)
#                   or "misplaced" (healthy beside the running release, but not in its place)
#   tags/current    the name of an image
#   containers/app  the name of its image, and "healthy" or "unhealthy"
#   git/2027.1/     the files of the release with this tag
#   calls           every call with its number
#   trouble         at which of them something goes wrong, for example "7 error". "7+ error" means: from the seventh call on, always
#     error  nothing happens, and the program says so
#     half   only for the start of a container: the old one is gone, and the new one cannot be made
#     done   it happens, but the answer gets lost
#     HUP, INT or TERM  the terminal sends this to deploy.sh and everything that belongs to it
# There is little $(...) here, because every one of them starts a process, and on Windows that takes a tenth of a second.
set -euo pipefail
shopt -s nullglob
me=${0##*/} # "docker" or "git"

if [ -z "${number-}" ]; then
  read -r number < "$WORLD/count"
  number=$((number + 1))
  echo "$number" > "$WORLD/count"
  line="$me $*"
  echo "$number ${line//$'\n'/ }" >> "$WORLD/calls"
  is_first=yes
fi

fail() {
  echo "The stand-in says: $*" >&2
  exit 1
}
unknown() {
  echo "$me $*" >> "$WORLD/unknown"
  fail "nobody taught me $me $*"
}

# ---------- trouble ----------

read -r at trouble < "$WORLD/trouble"
case $at in
  "$number") ;;
  *+) [ "$number" -ge "${at%+}" ] || trouble= ;;
  *) trouble= ;;
esac
case $trouble in
  error) fail "call $number does not work" ;;
  done) trap 'exit 1' EXIT ;;
  HUP | INT | TERM)
    # The real docker listens to these signals also when the script that called it ignores them. bash cannot do that by itself.
    if [ -n "${is_first-}" ]; then
      export number
      exec perl -e '$SIG{$_} = "DEFAULT" for qw(HUP INT TERM); exec @ARGV' /bin/bash "$0" "$@"
    fi
    read -r group < "$WORLD/group"
    kill -s "$trouble" -- "-$group" || true
    ;;
esac

# ---------- git ----------

if [ "$me" = git ]; then
  case "$*" in
    "rev-parse --verify --quiet refs/tags/"*"^{commit}")
      tag=${4#refs/tags/}
      tag=${tag%^*}
      [ -d "$WORLD/git/$tag" ] || exit 1
      echo "commit-of-$tag"
      ;;
    "-c core.fileMode=false diff --quiet commit-of-"*" -- compose.yaml deploy.sh")
      for file in compose.yaml deploy.sh; do cmp -s "$file" "$WORLD/git/${5#commit-of-}/$file" || exit 1; done
      ;;
    "archive commit-of-"*) tar -c -C "$WORLD/git/${2#commit-of-}" . ;;
    *) unknown "$*" ;;
  esac
  exit
fi

# ---------- docker ----------

cd "$WORLD"

# The service "app" runs the image "current", and "next" the image with its own name.
start() {
  local id release commit mood
  read -r id < "tags/${1/#app/current}" || fail "there is no image for $1"
  rm -f "containers/$1"
  [ "$trouble" != half ] || fail "the port is taken"
  . "images/$id"
  if [ "$mood" = sick ] || [ "$mood $1" = "misplaced app" ]; then
    echo "$id unhealthy" > "containers/$1"
    fail "container scouting-$1-1 is unhealthy"
  fi
  echo "$id healthy" > "containers/$1"
}

# For "--pull --tag scouting:next --build-arg RELEASE=... --label scouting.release=... --label scouting.commit=... FOLDER"
build() {
  local release=${7#*=} commit=${9#*=} folder=${10} mood
  [ -e "$folder/Dockerfile" ] && [ "$5" = "RELEASE=$release" ] || fail "this is no release"
  (cd "$folder" && echo *) > built
  read -r mood < "$folder/mood"
  echo "release=$release commit=$commit mood=$mood" > "images/$commit-$number"
  echo "$commit-$number" > tags/next
}

# Takes away every image without a name that no container uses.
prune() {
  local file id used=" "
  for file in tags/* containers/*; do
    read -r id _ < "$file"
    used+="$id "
  done
  for file in images/*; do [[ $used == *" ${file#*/} "* ]] || rm "$file"; done
}

UP="--detach --no-deps --force-recreate --wait --wait-timeout 120"
RELEASE='{{index .Config.Labels "scouting.release"}}' COMMIT='{{index .Config.Labels "scouting.commit"}}'

case "$*" in
  "compose version") ;;
  "info --format {{.DockerRootDir}}") echo /var/lib/docker ;;
  "compose config --quiet") if [ ! -e settings ]; then cat no-settings >&2; exit 1; fi ;;
  "compose config") cat settings ;;
  "compose config --services") cat parts ;;
  "volume create scouting_db" | "volume create scouting_data") : > "volumes/$3" ;;

  "image ls --quiet --no-trunc scouting:"*)
    if [ -e "tags/${5#*:}" ]; then
      read -r id < "tags/${5#*:}"
      echo "$id"
    fi
    ;;
  "image inspect --format $RELEASE $COMMIT "*)
    . "images/$5"
    echo "$release $commit"
    ;;
  "tag "*" scouting:"*)
    id=$2
    if [[ $id == scouting:* ]]; then read -r id < "tags/${id#*:}"; fi
    [ -e "images/$id" ] || fail "there is no image $2"
    echo "$id" > "tags/${3#*:}"
    ;;
  "image rm scouting:"*) rm "tags/${3#*:}" || fail "there is no image $3" ;;
  "image prune --force --filter label=scouting.release") prune ;;
  "build --pull --tag scouting:next --build-arg "*) build "${@:2}" ;;

  "compose ps --quiet --status running db") if [ -e containers/db ]; then echo container-of-db; fi ;;
  "compose up --detach --wait db" | "compose up --detach --no-deps proxy") echo "running healthy" > "containers/${!#}" ;;
  "compose --profile next up $UP app" | "compose --profile next up $UP next") start "${!#}" ;;
  "compose --profile next rm --stop --force next" | "compose rm --stop --force app") rm -f "containers/${!#}" ;;
  "compose --profile next logs --no-log-prefix --tail 25 "*) printf '\033[2KThese are the last words of %s.\n' "${!#}" ;; # Docker sends such codes too
  "compose ps --quiet --status running app") if [ -e containers/app ]; then echo container-of-app; fi ;;
  "inspect --format $RELEASE container-of-app")
    read -r id _ < containers/app
    . "images/$id"
    echo "$release"
    ;;

  "compose exec -T db psql "*" --command=select to_regnamespace('app') is not null") cat has-data ;;
  "compose exec -T db pg_dump "*) printf 'PGDMP and all the data' ;;
  "compose exec -T app node --eval "*) [ -e reachable ] ;;
  *) unknown "$*" ;;
esac
