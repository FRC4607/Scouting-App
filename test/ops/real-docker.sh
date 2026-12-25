#!/usr/bin/env bash
# Tries deploy.sh with the real Docker and the real git: a first setup, a new release, one that cannot start, the way back,
# and a backup that is put back. The checks run it on every push. By hand: bash test/ops/real-docker.sh
#
# Everything happens in a copy of the last commit, under the name "scouting-trial" and on ports of its own, and is taken away
# at the end. So it can also run on a computer where the app is in use.
set -euo pipefail

copy=$(mktemp -d)
git clone --quiet "$(dirname "${BASH_SOURCE[0]}")/../.." "$copy"
cd "$copy"
git config user.name Trial
git config user.email trial@localhost
cat > .env << 'END'
COMPOSE_PROJECT_NAME=scouting-trial
PUBLIC_URL=http://localhost:8089
APP_PORT=8089
TOOLS_PORT=127.0.0.1:5489
DB_PASSWORD=only-for-this-trial
TOOLS_PASSWORD=only-for-this-trial
TZ=UTC
END

clean_up() {
  docker compose --profile next down || true
  docker volume rm scouting-trial_db scouting-trial_data || true
  docker image rm scouting-trial:current scouting-trial:before || true
  rm -rf "$copy"
}
trap clean_up EXIT

wrong() {
  echo "WRONG: $*"
  docker compose logs --tail 50 || true
  exit 1
}

# What stands in the folder now becomes the release $1.
release() {
  git commit --quiet --all --allow-empty --message "Release $1"
  git tag "$1"
}

# The release $1 has to answer now.
expect() {
  local answer
  answer=$(curl --silent --fail http://localhost:8089/health) || true
  [[ $answer == *"\"version\":\"$1\""* ]] || wrong "release $1 should answer now, but the answer was: $answer"
}

on_server() { docker compose exec -T app node src/server/cli.ts "$@"; }

release 1
./deploy.sh 1
expect 1

release 2
./deploy.sh 2
expect 2

echo 'throw new Error("This release cannot start");' > src/server/main.ts
release 3
if ./deploy.sh 3 | tee told.txt; then wrong "a release that cannot start went live"; fi
grep --quiet "This release cannot start" told.txt || wrong "deploy.sh does not say why release 3 cannot start"
if grep --quiet $'\x1b' told.txt; then wrong "deploy.sh shows codes that only a terminal understands"; fi
expect 2

./deploy.sh --back
expect 1

on_server backup || true # it complains, because there is no second machine, but the dump on this one is made
dump=$(docker compose exec -T app sh -c 'ls /data/backups/scouting-*.dump')
on_server restore "$dump"
expect 1

# The user of outside programs can read the tables and nothing else. With the name "db" the database asks for the password.
as_tools() {
  docker compose exec -T -e PGPASSWORD=only-for-this-trial db psql --host=db --username=tools --dbname=scouting --command="$1"
}
as_tools "select count(*) from match_reports"
if as_tools "select count(*) from app.reports"; then wrong "the tools can read more than the tables"; fi

docker compose --profile next down --volumes
docker volume inspect scouting-trial_db scouting-trial_data > /dev/null || wrong "a docker compose command has deleted the data"
echo "Everything works with the real Docker."
