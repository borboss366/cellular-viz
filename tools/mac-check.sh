#!/bin/sh
# tools/mac-check.sh: check the show Mac before a set (the user, 16 Nov 15:57).
#
#   sh tools/mac-check.sh             all checks, then open the browser check page in Chrome
#   sh tools/mac-check.sh --no-open   do not open the browser check page
#   sh tools/mac-check.sh --json      the results as JSON (for Claude Code on the Mac)
#   MAC_CHECK_BASE=http://localhost:8790 sh tools/mac-check.sh   another server address
#
# One line per check: PASS / WARN / FAIL (INFO is not counted), the item, and for WARN / FAIL one fix step.
# The end: a count, and exit code 1 when a check FAILs. macOS built-ins only (sw_vers, sysctl, system_profiler,
# defaults, ps, lsof, curl, nc, open); POSIX sh. Plain ASCII.
#
# Tests (qa/runner/test/setup-check.test.mjs) run it on Linux with MAC_CHECK_FAKE=<folder>: each command's output is
# read from a file in that folder, and the file system paths start at MAC_CHECK_ROOT.

BASE="${MAC_CHECK_BASE:-http://localhost:8790}"
FAKE="${MAC_CHECK_FAKE:-}"
ROOT="${MAC_CHECK_ROOT:-}"
APPS="$ROOT/Applications"
TUNNEL='ssh -L 8790:localhost:8790 puggie@192.168.8.164'
START='sh tools/start-show.sh <pin>'
PAGE="$BASE/experiments/setup-check.html"
OPEN=1
JSON=0

for a in "$@"; do
  case "$a" in
    --no-open) OPEN=0 ;;
    --json) JSON=1 ;;
    -h|--help) sed -n '2,11p' "$0"; exit 0 ;;
    *) echo "unknown option: $a (use --no-open, --json)" >&2; exit 2 ;;
  esac
done

NPASS=0; NWARN=0; NFAIL=0; ROWS=''

# ---- output
esc() { printf '%s' "$1" | tr -d '\r\n\t' | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g'; }
report() {   # status item detail [fix]
  st=$1; item=$2; detail=$3; fix=${4:-}
  case "$st" in PASS) NPASS=$((NPASS + 1)); fix='' ;; WARN) NWARN=$((NWARN + 1)) ;; FAIL) NFAIL=$((NFAIL + 1)) ;; *) fix='' ;; esac
  if [ "$JSON" -eq 1 ]; then
    r="{\"status\":\"$st\",\"item\":\"$(esc "$item")\",\"detail\":\"$(esc "$detail")\",\"fix\":\"$(esc "$fix")\"}"
    if [ -z "$ROWS" ]; then ROWS=$r; else ROWS="$ROWS,$r"; fi
  else
    if [ -n "$fix" ]; then printf '%-4s %s: %s. %s\n' "$st" "$item" "$detail" "$fix"; else printf '%-4s %s: %s\n' "$st" "$item" "$detail"; fi
  fi
}

# ---- commands (MAC_CHECK_FAKE: canned output from files)
out() {   # name command... : the command's output (stderr dropped)
  n=$1; shift
  if [ -n "$FAKE" ]; then [ -f "$FAKE/$n" ] && cat "$FAKE/$n"; return 0; fi
  "$@" 2>/dev/null
}
ok() {    # name command... : the command's exit status (fake: the file holds "yes")
  n=$1; shift
  if [ -n "$FAKE" ]; then [ -f "$FAKE/$n" ] && grep -q '^yes' "$FAKE/$n"; return; fi
  "$@" >/dev/null 2>&1
}
http() {  # path : the HTTP status code, 000 when there is no answer
  if [ -n "$FAKE" ]; then
    c=$(awk -v p="$1" '$1 == p { print $2; exit }' "$FAKE/http" 2>/dev/null)
    echo "${c:-000}"; return
  fi
  c=$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "$BASE$1" 2>/dev/null)
  echo "${c:-000}"
}
plistver() {  # app bundle path : CFBundleShortVersionString (fake: a line "CFBundleShortVersionString=1.2" in Info.plist)
  p="$1/Contents/Info.plist"
  [ -f "$p" ] || return 0
  if [ -n "$FAKE" ]; then sed -n 's/^CFBundleShortVersionString=//p' "$p" | head -n 1; return 0; fi
  defaults read "$1/Contents/Info" CFBundleShortVersionString 2>/dev/null
}

# ---- 1. macOS and the chip
ver=$(out sw_vers sw_vers -productVersion)
if [ -z "$ver" ]; then
  report FAIL "macOS" "sw_vers gives no version (not a Mac?)" "Run this tool on the show Mac"
else
  if ok arm64 sh -c '[ "$(sysctl -n hw.optional.arm64 2>/dev/null)" = 1 ]'; then chip='Apple silicon'; else chip='Intel'; fi
  cpu=$(out cpu sysctl -n machdep.cpu.brand_string)
  major=${ver%%.*}
  case "$major" in ''|*[!0-9]*) major=0 ;; esac
  if [ "$major" -ge 12 ]; then report PASS "macOS" "macOS $ver, $chip${cpu:+ ($cpu)}"
  else report WARN "macOS" "macOS $ver, $chip${cpu:+ ($cpu)} is old" "Update macOS to version 12 or later"; fi
fi

# ---- 2. Google Chrome
chrome="$APPS/Google Chrome.app"
if [ -d "$chrome" ]; then
  v=$(plistver "$chrome")
  report PASS "Google Chrome" "installed, version ${v:-unknown}"
else
  report FAIL "Google Chrome" "not found in /Applications" "Install Google Chrome from google.com/chrome"
fi
# Chrome stops drawing a window that other windows cover fully (macOS occlusion; seen in the setup of 16 Nov): a
# covered conductor or stage window would stall. The main process (not the helpers) must run with the flag.
OCCL='--disable-backgrounding-occluded-windows'
# A headless Chrome (a tool's, not the user's window; the bug #487 fixed in start-chrome.sh, seen here 14 Dec) is left out.
cmain=$(out chrome_ps ps -axww -o command= | grep -E '/Google Chrome\.app/Contents/MacOS/Google Chrome( |$)' | grep -v -e ' --headless')
nmain=$(printf '%s\n' "$cmain" | grep -c .)
nflag=$(printf '%s\n' "$cmain" | grep -c -e " $OCCL")
if [ "$nmain" -eq 0 ]; then
  report INFO "Chrome occlusion" "Chrome is not running. Start it with $OCCL before the scene windows"
elif [ "$nflag" -eq "$nmain" ]; then
  report PASS "Chrome occlusion" "Chrome runs with $OCCL"
else
  report WARN "Chrome occlusion" "Chrome runs without $OCCL: a fully covered window stops drawing" "Quit Chrome. Run: open -na \"Google Chrome\" --args $OCCL"
fi

# ---- 3. Audio: BlackHole 2ch, a Multi-Output Device, the default output
audio=$(out sp_audio system_profiler SPAudioDataType)
if printf '%s\n' "$audio" | grep -q 'BlackHole 2ch'; then report PASS "BlackHole 2ch" "present"
else report FAIL "BlackHole 2ch" "not found" "Install BlackHole 2ch from existential.audio"; fi
if printf '%s\n' "$audio" | grep -q 'Multi-Output Device'; then report PASS "Multi-Output Device" "present"
else report FAIL "Multi-Output Device" "not found" "Open Audio MIDI Setup. Click + and select Create Multi-Output Device. Select your speakers and BlackHole 2ch"; fi
defout=$(printf '%s\n' "$audio" | awk '/^        [^ ].*:$/ { n = $0; sub(/^ +/, "", n); sub(/:$/, "", n) } /Default Output Device: Yes/ { print n; exit }')
case "$defout" in
  *Multi-Output*) report PASS "Default output" "$defout" ;;
  '') report WARN "Default output" "not found" "Open System Settings, Sound, Output. Select the Multi-Output Device" ;;
  *) report WARN "Default output" "$defout is the default output, not the Multi-Output Device" "Open System Settings, Sound, Output. Select the Multi-Output Device" ;;
esac
# A line input for a guest DJ (Saturday brief task 4): every device with input channels, minus BlackHole and the
# Mac's own microphone. PASS names them (the conductor's in=<label> is a part of one of these names)
ins=$(printf '%s\n' "$audio" | awk '/^        [^ ].*:$/ { n = $0; sub(/^ +/, "", n); sub(/:$/, "", n) } /^ +Input Channels: *[1-9]/ { if (n != "") print n; n = "" }')
linein=$(printf '%s\n' "$ins" | grep -v -i -E 'blackhole' | grep -v -i -E '^(macbook|imac|mac mini|mac studio|mac pro|built-in).*(microphone|input)$' | grep . | awk '{ printf "%s%s", (n++ ? ", " : ""), $0 }')
nin=$(printf '%s\n' "$ins" | grep -c .)
if [ -n "$linein" ]; then report PASS "Line input" "$linein"
elif [ "$nin" -eq 0 ]; then report WARN "Line input" "no audio input found" "Connect the USB audio interface. Then run this tool again. Fallback: the built-in microphone"
else report WARN "Line input" "only $(printf '%s\n' "$ins" | awk 'NF { printf "%s%s", (n++ ? ", " : ""), $0 }')" "Connect the USB audio interface. Then run this tool again. Fallback: the built-in microphone"; fi

# ---- 4. The Launch Control XL 3 on USB
usb=$(out sp_usb system_profiler SPUSBDataType)
usbh=$(out sp_usbhost system_profiler SPUSBHostDataType)
# system_profiler names it "LCXL3 1" on the show Mac (16 Nov), "Launch Control XL 3" elsewhere
lc=$(printf '%s\n%s\n' "$usb" "$usbh" | grep -Ei 'Launch Control|LCXL3' | head -n 1 | sed -e 's/^ *//' -e 's/:$//')
if [ -n "$lc" ]; then report PASS "LCXL3 on USB" "found: $lc"
else report WARN "LCXL3 on USB" "not found" "Connect the Launch Control XL 3 with a USB cable"; fi

# ---- 5. Displays
disp=$(out sp_displays system_profiler SPDisplaysDataType)
res=$(printf '%s\n' "$disp" | sed -n 's/^ *Resolution: *//p')
nd=$(printf '%s\n' "$res" | grep -c .)
reslist=$(printf '%s\n' "$res" | awk 'NF { printf "%s%s", (n++ ? "; " : ""), $0 }')
if [ "$nd" -ge 2 ]; then report PASS "Displays" "$nd displays: $reslist"
elif [ "$nd" -eq 1 ]; then report WARN "Displays" "1 display: $reslist (no projector)" "Connect the projector or the second display"
else report WARN "Displays" "no display found" "Connect the projector or the second display"; fi

# ---- 6. The show server and the pages (sets brief stage 2: the show is served from a pin on the Mac; the tunnel to
# the box's conductor is the fallback). /api/pin says what serves 8790.
if ok tunnel nc -z -G 2 localhost 8790; then
  pin=$(if [ -n "$FAKE" ]; then out pin_json true; else curl -s --max-time 5 "$BASE/api/pin" 2>/dev/null; fi)
  pin_name=$(printf '%s\n' "$pin" | sed -n 's/.*"name":"\([A-Za-z0-9-]*\)".*/\1/p')
  pin_commit=$(printf '%s\n' "$pin" | sed -n 's/.*"commit":"\([0-9a-f]\{7\}\)[0-9a-f]*".*/\1/p')
  if printf '%s\n' "$pin" | grep -q '"pinned":true'; then
    report PASS "Show server" "pin $pin_name ($pin_commit) on port 8790"
  elif printf '%s\n' "$pin" | grep -q '"label":"box"'; then
    report WARN "Show server" "the box's conductor through the tunnel (the fallback), not a pin" "Close the tunnel. Then start the show from its pin: $START"
  elif printf '%s\n' "$pin" | grep -q '"pinned":false'; then
    report WARN "Show server" "a working copy on port 8790 (not pinned, ${pin_commit:-?})" "Stop it. Then start the show from its pin: $START"
  else
    report WARN "Show server" "port 8790 answers, but not with /api/pin (an older server)" "Start the show from its pin: $START"
  fi
  set_json=$(if [ -n "$FAKE" ]; then out set_json true; else curl -s --max-time 5 "$BASE/experiments/set.json" 2>/dev/null; fi)
  scenes=$(printf '%s\n' "$set_json" | grep -o '"page"[[:space:]]*:[[:space:]]*"[^"]*"' | sed 's/.*"\([^"]*\)"$/\1/')
  bad=0; n=0
  for p in clock-conductor.html set.html set.json $scenes; do
    n=$((n + 1)); c=$(http "/experiments/$p")
    if [ "$c" != 200 ]; then bad=$((bad + 1)); report FAIL "Page $p" "HTTP $c" "Pin again from main (the pin lacks the page). Then run this tool again"; fi
  done
  if [ -z "$scenes" ]; then report WARN "Scenes" "set.json lists no scene" "Check experiments/set.json in the pin"; fi
  if [ "$bad" -eq 0 ]; then report PASS "Pages" "$n pages answer HTTP 200 (conductor, set, set.json, $(printf '%s\n' "$scenes" | grep -c .) scenes)"; fi
  # A headless Chrome a tool left open on 8790 (through the tunnel, days before) joins the show's relay as soon as a
  # pin takes the port (14 Dec: 40 connections from one). Its pages hold connections to 8790; walk each client up to
  # its Chrome main process and name the headless ones.
  conns=$(out conn_8790 lsof -nP -iTCP:8790 -sTCP:ESTABLISHED -F p)
  heads=$( { printf '%s\n' "$conns" | sed -n 's/^p//p' | sed 's/^/C /'; out chrome_tree ps -axww -o pid=,ppid=,command=; } | awk '
    $1 == "C" { c[$2] = 1; next }
    { pid = $1; par[pid] = $2; $1 = ""; $2 = ""; cmd[pid] = $0 }
    END {
      for (p in c) { q = p
        for (k = 0; k < 12 && q + 0 > 1; k++) {
          # the main process (Chrome, Chrome for Testing, Chromium, chrome-headless-shell: a tool may run any); a helper runs
          # the same binary with --type= (review #535): walk on past it. chrome-headless-shell is headless without the flag
          if ((cmd[q] ~ /\/Google Chrome( for Testing)?\.app\/Contents\/MacOS\/Google Chrome( for Testing)?( |$)/ || cmd[q] ~ /\/(chromium|Chromium|chrome-headless-shell)( |$)/) && cmd[q] !~ / --type=/) { if (cmd[q] ~ / --headless/ || cmd[q] ~ /\/chrome-headless-shell( |$)/) h[q] = 1; break }
          q = par[q]
        }
      }
      for (q in h) printf "%s ", q
    }')
  if [ -n "$heads" ]; then
    heads=${heads% }
    report WARN "Headless Chrome on 8790" "a headless Chrome (pid $heads) has pages on port 8790: they join the show's relay" "It is a tool's leftover, not your Chrome. Stop it: kill $heads"
  fi
else
  report FAIL "Show server" "nothing serves port 8790 on localhost" "Start the show from its pin: $START (fallback: the tunnel, $TUNNEL)"
fi

# ---- the end: the count, then the browser check page
NEXT="In Chrome, push Run checks. Look at: WebGL2 and the GPU, the LCXL3 DAW ports, the audio input (BlackHole; for a line-in show add ?in=<input> to the address to check that input), the shared clock (open the conductor page and push Play first), the panic channel."
if [ "$JSON" -eq 1 ]; then
  printf '{"tool":"mac-check","version":1,"base":"%s","results":[%s],"summary":{"pass":%d,"warn":%d,"fail":%d},"browserCheck":"%s","next":"%s"}\n' \
    "$(esc "$BASE")" "$ROWS" "$NPASS" "$NWARN" "$NFAIL" "$(esc "$PAGE")" "$(esc "$NEXT")"
else
  echo "Summary: $NPASS PASS, $NWARN WARN, $NFAIL FAIL"
fi
if [ "$OPEN" -eq 1 ] && [ -z "$FAKE" ]; then
  open -a "Google Chrome" "$PAGE" 2>/dev/null || [ "$JSON" -eq 1 ] || echo "Could not open Chrome. Open $PAGE in Chrome."
fi
if [ "$JSON" -eq 0 ]; then
  echo "Browser check: $PAGE"
  echo "$NEXT"
fi
[ "$NFAIL" -eq 0 ]
