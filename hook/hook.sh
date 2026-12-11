#!/usr/bin/env bash
# Claude Session Status: keeps the latest hook event of every Claude Code session.
# Sourced by the hook shell and limited to builtins, so the usual call forks nothing.

src=${BASH_SOURCE[0]}
[[ $src == */* ]] || src=./$src
dir="${src%/*}/sessions"

# the fields we need come before tool_input, which can be megabytes
if IFS= read -r -N 8192 payload; then cat > /dev/null; fi
payload=${payload%%\"tool_input\"*}

# REPLY = raw JSON string value of the first "$1" key
field() {
  local re='"'"$1"'"[[:space:]]*:[[:space:]]*"(([^"\\]|\\.)*)"'
  if [[ $payload =~ $re ]]; then REPLY=${BASH_REMATCH[1]}; else REPLY=; fi
}

field session_id; session=$REPLY
field agent_id; agent=$REPLY
field hook_event_name; event=$REPLY
[[ $session =~ ^[A-Za-z0-9-]+$ && $agent =~ ^[A-Za-z0-9_-]*$ ]] || exit 0

file="$dir/$session${agent:+.$agent}.json"
case $event in
  SessionEnd) rm -f "$dir/$session.json" "$dir/$session".*.json 2> /dev/null; exit 0 ;;
  SubagentStop) [[ -n $agent ]] && rm -f "$file" 2> /dev/null; exit 0 ;;
esac

field notification_type; notification=$REPLY
if [[ $event == Notification && $notification != permission_prompt && $notification != elicitation_dialog ]]; then
  exit 0
fi

field tool_name; tool=$REPLY
field transcript_path; transcript=$REPLY
field cwd; cwd=$REPLY

[[ -d $dir ]] || mkdir -p "$dir" 2> /dev/null
printf '{"event":"%s","notification_type":"%s","tool_name":"%s","transcript_path":"%s","cwd":"%s"}\n' \
  "$event" "$notification" "$tool" "$transcript" "$cwd" 2> /dev/null > "$file"
exit 0
