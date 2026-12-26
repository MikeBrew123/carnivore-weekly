#!/bin/zsh
# CW New Year 2027 emails (launchd com.minibrew.cw.new-year, via run-task.sh, which
# alerts Brew on a failure). Runs at 08:00, 11:00 and 14:00 Pacific on Jan 1, 4, 6, 11
# and 14; the later slots only pick up what an earlier one missed. The script itself
# refuses any other date. Texts Brew once when a run finishes a send.
# Stop it all: launchctl bootout gui/$(id -u)/com.minibrew.cw.new-year
# Source of truth: carnivore-weekly/scripts/mini/. Install: copy to ~/bin.
export PATH=/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin TZ=America/Vancouver
cd $HOME/Developer/carnivore-weekly || exit 1
mkdir -p logs
out=$(/opt/homebrew/bin/python3 scripts/send_new_year.py --send 2>&1); rc=$?
print -r -- "$(date '+%F %T') exit=$rc"$'\n'"$out" >> logs/new_year_send.log
print -r -- "$out"
result=$(print -r -- "$out" | grep '^RESULT')
if (( rc == 0 )) && [[ -n $result && $result != *"sent 0,"* ]]; then
  ~/bin/notify.sh "✅ Carnivore Weekly January email went out. ${result#RESULT }"
fi
exit $rc
