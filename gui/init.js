const plugin = require("@opencode/plugin")

const indicator = `
export LC_ALL=C
case "$XDG_CURRENT_DESKTOP" in
    *Cinnamon*) ;;
    *) exit 0 ;;
esac
[ "$XDG_SESSION_TYPE" = x11 ] && [ -n "$DISPLAY" ] && [ -d "$XDG_RUNTIME_DIR" ] || exit 0
command -v xprop >/dev/null && command -v flock >/dev/null || exit 0

owner_pid=$PPID
property=_NET_WM_XAPP_PROGRESS
minimum=18
maximum=66
stride=8
window=

# Let the previous helper clear its overlay before a plugin reload can set a new one.
umask 077
exec 9>"$XDG_RUNTIME_DIR/opencode-cinnamon-busy-$owner_pid.lock"
flock -w 2 9 || exit 0

read_owned_window() {
    info=$(xprop -id "$1" WM_CLASS _NET_WM_PID "$property" 2>/dev/null) || return 1
    info=$'\\n'"$info"$'\\n'
    [[ $info == *$'\\n'"_NET_WM_PID(CARDINAL) = $owner_pid"$'\\n'* &&
        $info == *$'\\n''WM_CLASS(STRING) = "ai.opencode.desktop", "ai.opencode.desktop"'$'\\n'* ]]
}

find_window() {
    match=
    clients=$(xprop -root _NET_CLIENT_LIST 2>/dev/null) || return 1
    ids=$(printf '%s\\n' "$clients" | sed 's/^[^#]*# //;s/,//g')
    for candidate in $ids; do
        case "$candidate" in 0x*) ;; *) continue ;; esac
        read_owned_window "$candidate" || continue
        [ -z "$match" ] || return 1
        match=$candidate
    done
    [ -n "$match" ]
}

set_progress() {
    xprop -id "$1" -f "$property" 32c -set "$property" "$2" 2>/dev/null
}

start_indicator() {
    if [ -z "$window" ] && find_window && read_owned_window "$match" &&
        [[ $info == *$'\\n'"$property:  not found."$'\\n'* ]] && set_progress "$match" "$minimum"; then
        window=$match
        progress=$minimum
        step=$stride
    fi
}

still_owns_indicator() {
    [ -n "$window" ] && read_owned_window "$window" &&
        [[ $info == *$'\\n'"$property(CARDINAL) = $progress"$'\\n'* ]]
}

advance_indicator() {
    local next=$((progress + step))
    if still_owns_indicator && set_progress "$window" "$next"; then
        progress=$next
        if (( progress == minimum || progress == maximum )); then
            step=$((-step))
        fi
    else
        window=
    fi
}

clear_indicator() {
    if still_owns_indicator; then
        xprop -id "$window" -remove "$property" 2>/dev/null
    fi
    window=
}

trap clear_indicator EXIT
trap 'exit 0' HUP INT TERM
while true; do
    read_args=()
    [ -z "$window" ] || read_args=(-t 0.12)
    if IFS= read -r "\${read_args[@]}" state; then
        case "$state" in
            busy) start_indicator ;;
            idle) clear_indicator ;;
        esac
    elif [ "$?" -gt 128 ]; then
        advance_indicator
    else
        break
    fi
done
`

module.exports = plugin.defineWindow((ctx) => {
  const sessions = ctx.GetService("Sessions")
  const tabs = ctx.GetService("Tabs")
  const process = ctx.GetService("Process")
  let helper
  let busy = false

  function update() {
    const working = sessions.Open().some((session) => session.status === "busy")
    if (working === busy) return
    busy = working

    if (busy && !helper?.Running()) {
      // Seed stdin when spawning; the helper may not be ready for Write yet.
      helper = process.Spawn({
        program: "/bin/bash",
        args: ["-c", indicator],
        stdin: "busy\n",
        keepStdin: true,
        detached: true,
      })
      return
    }
    helper?.Write(busy ? "busy\n" : "idle\n")
  }

  sessions.Changed.Connect(update)
  tabs.Changed.Connect(update)
  ctx.Disposing.Connect(() => helper?.Write("", true))
  update()
})
