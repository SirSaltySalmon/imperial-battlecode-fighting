#!/bin/sh
# Hermetic test of the workspace launcher `ibc` and of `setup.sh` (apps/cli/templates/workspace/).
#
#   sh tools/test_setup.sh      also: bash tools/test_setup.sh, dash tools/test_setup.sh
#
# Builds fake releases under out/ (an archive per target holding a stub `ibc` that logs its arguments and
# environment, and a viewer, plus SHA256SUMS), which setup.sh downloads through IBC_RELEASE_URL=file://..., and
# a fake template (sdk/VERSION, sdk/SHA256SUMS, sdk/viewer, a bot that must survive, no sdk/bin). The scripts
# run with a scratch HOME and a bare environment, under the same shell as this test (override with
# SETUP_SH=/path/to/shell).

ROOT=$(cd "$(dirname "$0")/.." && pwd)
SCRIPTS="$ROOT/apps/cli/templates/workspace"
WORK="$ROOT/out/test_setup.$$"
SETUP_SH=${SETUP_SH:-$(ps -o comm= -p $$ 2>/dev/null | sed 's/^-//')}
case "$SETUP_SH" in
    */*) ;;
    "") SETUP_SH=/bin/sh ;;
    *) SETUP_SH=$(command -v "$SETUP_SH" || echo /bin/sh) ;;
esac
BASE_PATH=/usr/bin:/bin:/usr/sbin:/sbin
TARGETS="aarch64-apple-darwin x86_64-apple-darwin x86_64-unknown-linux-musl aarch64-unknown-linux-musl
x86_64-pc-windows-msvc aarch64-pc-windows-msvc"
RELEASES="$WORK/releases"
STUBS="$WORK/stubs"
FAILED=0
CASES=0

fail() {
    printf 'FAIL [%s]: %s\n' "$CASE" "$*"
    FAILED=$((FAILED + 1))
}
check() { # check <description> <command...>
    what=$1
    shift
    "$@" || fail "$what"
}
begin() {
    CASE=$1
    CASES=$((CASES + 1))
    H="$WORK/home-$CASES"
    mkdir -p "$H"
    LOG="$H/ibc-calls.log"
    OUT="$H/output.txt"
    : >"$LOG"
}

# run <script> [VAR=value ...] [-- arguments]: runs a workspace script from $WORK in a bare environment that
# downloads from the fake releases; output in $OUT, exit code in $RC. VAR=value words must not contain spaces.
run() {
    script=$1
    shift
    vars=
    while [ $# -gt 0 ] && [ "$1" != -- ]; do
        vars="$vars $1"
        shift
    done
    [ "${1:-}" = -- ] && shift
    # shellcheck disable=SC2086
    (cd "$WORK" && env -i HOME="$H" SHELL=/bin/zsh PATH="$BASE_PATH" IBC_STUB_LOG="$LOG" \
        IBC_RELEASE_URL="file://$RELEASES" $vars "$SETUP_SH" "$TPL/$script" "$@") >"$OUT" 2>&1
    RC=$?
}
run_setup() { run setup.sh "$@"; }

ran_ok() { [ "$RC" = 0 ] || fail "exited $RC: $(cat "$OUT")"; }
ran_failed() { [ "$RC" != 0 ] || fail "succeeded but should have failed: $(cat "$OUT")"; }
output_has() { grep -qF -- "$1" "$OUT" || fail "output lacks '$1': $(cat "$OUT")"; }
output_lacks() { ! grep -qF -- "$1" "$OUT" || fail "output has '$1': $(cat "$OUT")"; }
log_has() { grep -qxF -- "$1" "$LOG" || fail "ibc was not called with '$1'; calls: $(cat "$LOG")"; }
no_toolchain_call() { ! grep -q '^argv:toolchain' "$LOG" || fail "unexpected toolchain call: $(cat "$LOG")"; }
count_line() { # count_line <file>: how many PATH lines setup.sh put in it
    if [ -f "$1" ]; then grep -c 'added by ibc setup.sh' "$1"; else echo 0; fi
}
no_staging_left() { ! ls -a "$1" | grep -q '^\.ibc-'; }
snapshot() { find "$TPL" -type f -exec cksum {} + | sort; }

host_target() {
    case "$(uname -s)/$(uname -m)" in
        Darwin/arm64) echo aarch64-apple-darwin ;;
        Darwin/x86_64) echo x86_64-apple-darwin ;;
        Linux/x86_64) echo x86_64-unknown-linux-musl ;;
        Linux/aarch64) echo aarch64-unknown-linux-musl ;;
        *) echo "unsupported host for this test: $(uname -s) $(uname -m)" >&2 && exit 1 ;;
    esac
}
exe_of() { case "$1" in *windows*) echo ibc.exe ;; *) echo ibc ;; esac }
sha_of() {
    if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1"; else shasum -a 256 "$1"; fi | cut -d ' ' -f 1
}

# make_release <version>: $RELEASES/v<version>/ with an archive per target (a stub ibc and a viewer that
# setup.sh must ignore) and SHA256SUMS; the unpacked stubs stay in $STUBS/<version>/<target>/.
make_release() {
    mkdir -p "$RELEASES/v$1"
    for t in $TARGETS; do
        exe=$(exe_of "$t")
        dir="$STUBS/$1/$t"
        mkdir -p "$dir/viewer"
        cat >"$dir/$exe" <<EOF
#!/bin/sh
# stub ibc $1 for $t
{
    echo "self:\$0"
    for a in "\$@"; do echo "argv:\$a"; done
    echo "viewer:\${IBC_VIEWER_DIR-<unset>}"
} >>"\$IBC_STUB_LOG"
[ "\$1" = toolchain ] && [ -n "\${IBC_STUB_TOOLCHAIN_FAILS:-}" ] && exit 3
exit "\${IBC_STUB_EXIT:-0}"
EOF
        chmod +x "$dir/$exe"
        printf 'archive viewer %s\n' "$1" >"$dir/viewer/index.html"
        (cd "$dir" && tar -czf "$RELEASES/v$1/ibc-$1-$t.tar.gz" "$exe" viewer)
        printf '%s  %s\n' "$(sha_of "$RELEASES/v$1/ibc-$1-$t.tar.gz")" "ibc-$1-$t.tar.gz"
    done >"$RELEASES/v$1/SHA256SUMS"
}

# make_template <dir> <version>: a template without sdk/bin; its scripts are the ones under test.
make_template() {
    rm -rf "$1"
    mkdir -p "$1/sdk/viewer" "$1/bots/mine"
    printf '%s\n' "$2" >"$1/sdk/VERSION"
    cp "$RELEASES/v$2/SHA256SUMS" "$1/sdk/SHA256SUMS"
    printf 'viewer %s\n' "$2" >"$1/sdk/viewer/index.html"
    printf 'sdk file of %s\n' "$2" >"$1/sdk/only-in-$2"
    printf 'readme %s\n' "$2" >"$1/README.md"
    printf 'ignore %s\n' "$2" >"$1/.gitignore"
    printf 'my bot %s\n' "$2" >"$1/bots/mine/bot.py"
    for f in ibc ibc.cmd setup.sh setup.cmd; do
        cp "$SCRIPTS/$f" "$1/$f"
    done
}
fresh_template() { make_template "$TPL" 0.1.0; }

# fill_cache <version>: what setup.sh would download, for every target (the launcher tests run them all).
fill_cache() {
    for t in $TARGETS; do
        mkdir -p "$TPL/sdk/bin/$t"
        cp "$STUBS/$1/$t/$(exe_of "$t")" "$TPL/sdk/bin/$t/"
    done
}

# set_sum <archive> <sha256>: replaces that archive's line in the template's SHA256SUMS.
set_sum() {
    grep -vF "  $1" "$TPL/sdk/SHA256SUMS" >"$WORK/sums"
    [ -z "$2" ] || printf '%s  %s\n' "$2" "$1" >>"$WORK/sums"
    mv "$WORK/sums" "$TPL/sdk/SHA256SUMS"
}

# A command that shadows a system one, on PATH ahead of it.
fake_bin() { # fake_bin <dir> <name> <body>
    mkdir -p "$1"
    printf '#!/bin/sh\n%s\n' "$3" >"$1/$2"
    chmod +x "$1/$2"
}
fake_uname() { # fake_uname <dir> <os> <machine>
    fake_bin "$1" uname "case \"\$1\" in -m) echo $3 ;; *) echo $2 ;; esac"
}

TARGET=$(host_target) || exit 1
ARCHIVE="ibc-0.1.0-$TARGET.tar.gz"
TPL="$WORK/template dir"
mkdir -p "$WORK"
echo "testing with $SETUP_SH (host target $TARGET)"
make_release 0.1.0
make_release 0.2.0
SHA=$(sha_of "$RELEASES/v0.1.0/$ARCHIVE")

# Template archives for `update`: GitHub's shape (one wrapping directory) and a plain one.
NEXT="$WORK/next/ibc-fighting-template-main"
make_template "$NEXT" 0.2.0
# The new setup.sh must never run in the middle of an update.
i=0
while [ $i -lt 3000 ]; do
    echo 'echo SHOULD-NOT-RUN; exit 7'
    i=$((i + 1))
done >"$NEXT/setup.sh"
(cd "$WORK/next" && tar -czf "$WORK/next-wrapped.tar.gz" ibc-fighting-template-main)
(cd "$NEXT" && tar -czf "$WORK/next-plain.tar.gz" .)
make_template "$WORK/same/ibc-fighting-template-main" 0.1.0
(cd "$WORK/same" && tar -czf "$WORK/same.tar.gz" ibc-fighting-template-main)
size=$(wc -c <"$WORK/next-wrapped.tar.gz")
head -c $((size / 2)) "$WORK/next-wrapped.tar.gz" >"$WORK/truncated.tar.gz"

# Broken releases of 0.1.0 for this machine: a truncated archive, and one without ibc.
mkdir -p "$WORK/truncated/v0.1.0" "$WORK/no-ibc/v0.1.0"
size=$(wc -c <"$RELEASES/v0.1.0/$ARCHIVE")
head -c $((size / 2)) "$RELEASES/v0.1.0/$ARCHIVE" >"$WORK/truncated/v0.1.0/$ARCHIVE"
(cd "$STUBS/0.1.0/$TARGET" && tar -czf "$WORK/no-ibc/v0.1.0/$ARCHIVE" viewer)

# --- the launcher -----------------------------------------------------------------------------------

fresh_template

begin "launcher before setup"
run ibc -- version
ran_failed
output_has "$TPL/sdk/bin/$TARGET/ibc is missing"
output_has "run ./setup.sh first"
check "nothing ran" test ! -s "$LOG"

fill_cache 0.1.0

begin "launcher runs this machine's binary with arguments intact"
run ibc -- run "a b" "" 'q"uote' '$HOME'
ran_ok
log_has "self:$TPL/sdk/bin/$TARGET/ibc"
log_has "argv:run"
log_has "argv:a b"
log_has "argv:"
log_has 'argv:q"uote'
log_has 'argv:$HOME'
check "five arguments" test "$(grep -c '^argv:' "$LOG")" = 5
log_has "viewer:$TPL/sdk/viewer"

begin "launcher keeps IBC_VIEWER_DIR when set"
run ibc IBC_VIEWER_DIR=/somewhere/else -- view
log_has "viewer:/somewhere/else"

begin "launcher passes the exit code through"
run ibc IBC_STUB_EXIT=42 -- run
check "exit code 42" test "$RC" = 42

for case in "Linux aarch64 aarch64-unknown-linux-musl/ibc" "Linux x86_64 x86_64-unknown-linux-musl/ibc" \
    "Darwin x86_64 x86_64-apple-darwin/ibc" "Darwin arm64 aarch64-apple-darwin/ibc" \
    "MINGW64_NT-10.0-22631 x86_64 x86_64-pc-windows-msvc/ibc.exe" \
    "MSYS_NT-10.0 aarch64 aarch64-pc-windows-msvc/ibc.exe"; do
    # shellcheck disable=SC2086
    set -- $case
    begin "launcher on $1 $2"
    fake_uname "$H/fake" "$1" "$2"
    run ibc PATH="$H/fake:$BASE_PATH" -- version
    ran_ok
    log_has "self:$TPL/sdk/bin/$3"
done

begin "launcher on an unsupported platform"
fake_uname "$H/fake" SunOS sparc64
run ibc PATH="$H/fake:$BASE_PATH" -- version
ran_failed
output_has "no build for SunOS on sparc64"

begin "launcher with another machine's binary missing"
rm "$TPL/sdk/bin/aarch64-unknown-linux-musl/ibc"
fake_uname "$H/fake" Linux aarch64
run ibc PATH="$H/fake:$BASE_PATH" -- version
ran_failed
output_has "$TPL/sdk/bin/aarch64-unknown-linux-musl/ibc is missing (detected Linux on aarch64); run ./setup.sh first"

begin "launcher restores a dropped executable bit"
chmod -x "$TPL/sdk/bin/$TARGET/ibc"
run ibc -- version
ran_ok
log_has "argv:version"
check "executable again" test -x "$TPL/sdk/bin/$TARGET/ibc"
fresh_template

# --- setup.sh: install and PATH ---------------------------------------------------------------------

begin "fresh install"
run_setup
ran_ok
output_has "downloading ibc 0.1.0 for $TARGET from file://$RELEASES/v0.1.0/$ARCHIVE"
check "ibc downloaded" cmp -s "$TPL/sdk/bin/$TARGET/ibc" "$STUBS/0.1.0/$TARGET/ibc"
check "checksum kept" test "$(cat "$TPL/sdk/bin/$TARGET/archive.sha256")" = "$SHA"
check "only this machine's ibc" test "$(ls "$TPL/sdk/bin")" = "$TARGET"
check "no staging left in the workspace" no_staging_left "$TPL"
check "ibc copied" cmp -s "$H/.ibc/bin/ibc" "$TPL/sdk/bin/$TARGET/ibc"
check "ibc executable" test -x "$H/.ibc/bin/ibc"
check "committed viewer copied, not the archive's" cmp -s "$H/.ibc/bin/viewer/index.html" "$TPL/sdk/viewer/index.html"
check "zshrc edited" test "$(count_line "$H/.zshrc")" = 1
check "zshrc line" grep -qxF 'export PATH="$HOME/.ibc/bin:$PATH"  # added by ibc setup.sh' "$H/.zshrc"
check "no staging left" no_staging_left "$H/.ibc"
output_has 'export PATH="$HOME/.ibc/bin:$PATH"'
output_has "ibc run bots/py-starter bots/py-starter"
output_has "ibc view"
output_has "wasi-sdk (173 MB)"
log_has "self:$H/.ibc/bin/ibc"
log_has "argv:toolchain"
log_has "argv:install"
check "all compilers" test "$(grep '^argv:' "$LOG" | tr '\n' ' ')" = "argv:toolchain argv:install argv:rust argv:cpp "

begin "second run changes nothing and downloads nothing"
run_setup -- python
before=$(snapshot)
run_setup IBC_RELEASE_URL=file:///nonexistent -- python
ran_ok
output_has "ibc 0.1.0 for $TARGET is already downloaded"
output_has "already installed"
check "workspace unchanged" test "$before" = "$(snapshot)"
check "profile changed once" test "$(count_line "$H/.zshrc")" = 1

begin "a download for another checksum is replaced"
run_setup -- python
echo 0000 >"$TPL/sdk/bin/$TARGET/archive.sha256"
printf '# changed\n' >>"$TPL/sdk/bin/$TARGET/ibc"
run_setup -- python
ran_ok
output_has "downloading ibc 0.1.0"
check "ibc downloaded again" cmp -s "$TPL/sdk/bin/$TARGET/ibc" "$STUBS/0.1.0/$TARGET/ibc"
check "checksum kept" test "$(cat "$TPL/sdk/bin/$TARGET/archive.sha256")" = "$SHA"
check "new copy installed" cmp -s "$H/.ibc/bin/ibc" "$TPL/sdk/bin/$TARGET/ibc"

begin "a changed binary is installed again"
run_setup -- python
printf '# changed\n' >>"$TPL/sdk/bin/$TARGET/ibc"
run_setup -- python
ran_ok
output_lacks "already installed"
check "new copy" cmp -s "$H/.ibc/bin/ibc" "$TPL/sdk/bin/$TARGET/ibc"
fresh_template

begin "profile without a trailing newline"
printf 'alias x=y' >"$H/.zshrc"
run_setup -- python
ran_ok
check "user line kept" grep -qxF 'alias x=y' "$H/.zshrc"
check "line added" test "$(count_line "$H/.zshrc")" = 1

begin "bash"
run_setup SHELL=/bin/bash -- python
ran_ok
run_setup SHELL=/usr/local/bin/bash -- python
check "bashrc edited once" test "$(count_line "$H/.bashrc")" = 1
if [ "$(uname -s)" = Darwin ]; then
    check "bash_profile edited once on macOS" test "$(count_line "$H/.bash_profile")" = 1
else
    check "bash_profile untouched off macOS" test ! -e "$H/.bash_profile"
fi
check "zshrc untouched" test ! -e "$H/.zshrc"

if [ "$(uname -s)" = Darwin ]; then
    begin "bash on macOS with only a .profile"
    printf 'export A=1\n' >"$H/.profile"
    run_setup SHELL=/bin/bash -- python
    ran_ok
    check "profile edited" test "$(count_line "$H/.profile")" = 1
    check "no bash_profile hiding .profile" test ! -e "$H/.bash_profile"
fi

begin "unknown shell"
run_setup SHELL=/bin/tcsh -- python
run_setup SHELL=/bin/tcsh -- python
ran_ok
check "profile edited once" test "$(count_line "$H/.profile")" = 1
check "zshrc untouched" test ! -e "$H/.zshrc"

begin "no SHELL"
(cd "$WORK" && env -i HOME="$H" PATH="$BASE_PATH" IBC_STUB_LOG="$LOG" "$SETUP_SH" "$TPL/setup.sh" python) >"$OUT" 2>&1
RC=$?
ran_ok
# bash sets SHELL to the user's login shell when it is unset; dash leaves it unset (and gets .profile).
output_has "added ibc to PATH in $H/."

begin "fish"
run_setup SHELL=/usr/bin/fish -- python
ran_ok
check "fish config" grep -qxF 'set -gx PATH "$HOME/.ibc/bin" $PATH  # added by ibc setup.sh' "$H/.config/fish/config.fish"

begin "IBC_NO_MODIFY_PATH"
run_setup IBC_NO_MODIFY_PATH=1 -- python
ran_ok
check "ibc installed" test -x "$H/.ibc/bin/ibc"
check "no profile written" test -z "$(ls -A "$H" | grep -v -e '^\.ibc$' -e '^output.txt$' -e '^ibc-calls.log$')"
output_has 'export PATH="$HOME/.ibc/bin:$PATH"'
output_lacks "new terminals will find ibc"

begin "already on PATH"
run_setup PATH="$H/.ibc/bin:$BASE_PATH" -- python
ran_ok
check "no profile edited" test ! -e "$H/.zshrc"

begin "IBC_INSTALL_DIR outside HOME"
run_setup IBC_INSTALL_DIR="$WORK/elsewhere-$CASES/bin/" -- python
ran_ok
check "installed there" test -x "$WORK/elsewhere-$CASES/bin/ibc"
check "absolute path in profile" grep -qF "export PATH=\"$WORK/elsewhere-$CASES/bin:\$PATH\"" "$H/.zshrc"

begin "unsupported platform"
fake_uname "$H/fake" SunOS sparc64
run_setup PATH="$H/fake:$BASE_PATH"
ran_failed
output_has "no ibc build for SunOS on sparc64"
check "nothing installed" test ! -e "$H/.ibc"

begin "another platform downloads its own archive"
fake_uname "$H/fake" Linux aarch64
run_setup PATH="$H/fake:$BASE_PATH" -- python
ran_ok
check "its ibc downloaded" cmp -s "$TPL/sdk/bin/aarch64-unknown-linux-musl/ibc" \
    "$STUBS/0.1.0/aarch64-unknown-linux-musl/ibc"
check "its ibc installed" cmp -s "$H/.ibc/bin/ibc" "$STUBS/0.1.0/aarch64-unknown-linux-musl/ibc"
fresh_template

# --- setup.sh: download failures --------------------------------------------------------------------

# fails_cleanly <message>: setup failed with it, and the workspace and the install are as they were.
fails_cleanly() {
    ran_failed
    output_has "$1"
    check "workspace unchanged" test "$before" = "$(snapshot)"
    check "no staging left in the workspace" no_staging_left "$TPL"
    check "nothing installed" test ! -e "$H/.ibc"
}

begin "no checksum for this machine's archive"
set_sum "$ARCHIVE" ""
before=$(snapshot)
run_setup -- python
fails_cleanly "sdk/SHA256SUMS has no checksum for $ARCHIVE"
check "no download" test ! -e "$TPL/sdk/bin"
fresh_template

begin "no SHA256SUMS"
rm "$TPL/sdk/SHA256SUMS"
before=$(snapshot)
run_setup -- python
fails_cleanly "sdk/SHA256SUMS is missing"
fresh_template

begin "an archive that does not match its checksum"
set_sum "$ARCHIVE" "$(sha_of "$RELEASES/v0.2.0/ibc-0.2.0-$TARGET.tar.gz")"
before=$(snapshot)
run_setup -- python
fails_cleanly "$ARCHIVE has checksum $SHA, but sdk/SHA256SUMS says"
check "no download kept" test ! -e "$TPL/sdk/bin"
fresh_template

begin "a bad download leaves the previous one in place"
mkdir -p "$TPL/sdk/bin/$TARGET"
cp "$STUBS/0.1.0/$TARGET/ibc" "$TPL/sdk/bin/$TARGET/ibc"
echo stale >"$TPL/sdk/bin/$TARGET/archive.sha256"
before=$(snapshot)
run_setup IBC_RELEASE_URL="file://$WORK/truncated" -- python
fails_cleanly "has checksum"
fresh_template

begin "the sha256sum format's binary marker"
sed 's/  / */' "$RELEASES/v0.1.0/SHA256SUMS" >"$TPL/sdk/SHA256SUMS"
run_setup -- python
ran_ok
check "checksum kept" test "$(cat "$TPL/sdk/bin/$TARGET/archive.sha256")" = "$SHA"
fresh_template

begin "a truncated archive with a matching checksum"
set_sum "$ARCHIVE" "$(sha_of "$WORK/truncated/v0.1.0/$ARCHIVE")"
before=$(snapshot)
run_setup IBC_RELEASE_URL="file://$WORK/truncated" -- python
fails_cleanly "could not unpack $ARCHIVE; nothing was changed"
fresh_template

begin "an archive without ibc"
set_sum "$ARCHIVE" "$(sha_of "$WORK/no-ibc/v0.1.0/$ARCHIVE")"
before=$(snapshot)
run_setup IBC_RELEASE_URL="file://$WORK/no-ibc" -- python
fails_cleanly "$ARCHIVE has no ibc; nothing was changed"
fresh_template

begin "a download that fails"
before=$(snapshot)
run_setup IBC_RELEASE_URL="file://$WORK/no-such-release" -- python
fails_cleanly "download failed: file://$WORK/no-such-release/v0.1.0/$ARCHIVE"

begin "unknown argument"
run_setup -- java
ran_failed
output_has "unknown argument: java"
check "nothing installed" test ! -e "$H/.ibc"

# --- setup.sh: compilers ----------------------------------------------------------------------------

begin "python needs no compiler"
run_setup -- python
ran_ok
output_has "python bots need no compiler"
no_toolchain_call

begin "rust"
run_setup -- rust
ran_ok
check "rust only" test "$(grep '^argv:' "$LOG" | tr '\n' ' ')" = "argv:toolchain argv:install argv:rust "
output_has "rustup"
output_lacks "wasi-sdk"

begin "rust cpp"
run_setup -- cpp python rust
ran_ok
check "rust and cpp" test "$(grep '^argv:' "$LOG" | tr '\n' ' ')" = "argv:toolchain argv:install argv:rust argv:cpp "

begin "a failed compiler install still leaves ibc installed"
run_setup IBC_STUB_TOOLCHAIN_FAILS=1 -- cpp
ran_failed
output_has "ibc toolchain install cpp failed"
check "ibc installed" test -x "$H/.ibc/bin/ibc"
check "PATH edited" test "$(count_line "$H/.zshrc")" = 1

# --- setup.sh update --------------------------------------------------------------------------------

begin "update from GitHub's archive"
before=$(snapshot)
run_setup IBC_TEMPLATE_URL="file://$WORK/next-wrapped.tar.gz" -- update
ran_ok
output_lacks "SHOULD-NOT-RUN"
output_has "updated the workspace from ibc 0.1.0 to 0.2.0"
for f in ibc ibc.cmd setup.sh setup.cmd sdk/VERSION sdk/SHA256SUMS sdk/viewer/index.html sdk/only-in-0.2.0; do
    check "$f replaced" cmp -s "$TPL/$f" "$NEXT/$f"
done
check "new ibc downloaded" cmp -s "$TPL/sdk/bin/$TARGET/ibc" "$STUBS/0.2.0/$TARGET/ibc"
check "new checksum kept" test "$(cat "$TPL/sdk/bin/$TARGET/archive.sha256")" = \
    "$(sha_of "$RELEASES/v0.2.0/ibc-0.2.0-$TARGET.tar.gz")"
check "old sdk file gone" test ! -e "$TPL/sdk/only-in-0.1.0"
check "bot kept" grep -qxF 'my bot 0.1.0' "$TPL/bots/mine/bot.py"
check "README kept" grep -qxF 'readme 0.1.0' "$TPL/README.md"
check ".gitignore kept" grep -qxF 'ignore 0.1.0' "$TPL/.gitignore"
check "new ibc installed" cmp -s "$H/.ibc/bin/ibc" "$STUBS/0.2.0/$TARGET/ibc"
check "no staging left in the workspace" no_staging_left "$TPL"
no_toolchain_call
fresh_template

begin "update from a plain archive, with a language"
run_setup IBC_TEMPLATE_URL="file://$WORK/next-plain.tar.gz" -- update rust
ran_ok
check "VERSION replaced" grep -qxF 0.2.0 "$TPL/sdk/VERSION"
check "rust compiler" test "$(grep '^argv:' "$LOG" | tr '\n' ' ')" = "argv:toolchain argv:install argv:rust "
fresh_template

begin "update when already up to date"
run_setup -- python
before=$(snapshot)
run_setup IBC_TEMPLATE_URL="file://$WORK/same.tar.gz" IBC_RELEASE_URL=file:///nonexistent -- update
ran_ok
output_has "already up to date (ibc 0.1.0)"
output_has "already installed"
check "workspace unchanged" test "$before" = "$(snapshot)"
check "no staging left in the workspace" no_staging_left "$TPL"

begin "update at the same version repairs a damaged workspace"
run_setup -- python
rm "$TPL/sdk/bin/$TARGET/ibc" "$TPL/ibc.cmd"
run_setup IBC_TEMPLATE_URL="file://$WORK/same.tar.gz" -- update
ran_ok
output_lacks "already up to date"
check "binary back" cmp -s "$TPL/sdk/bin/$TARGET/ibc" "$STUBS/0.1.0/$TARGET/ibc"
check "ibc.cmd back" test -f "$TPL/ibc.cmd"
check "bot kept" grep -qxF 'my bot 0.1.0' "$TPL/bots/mine/bot.py"
fresh_template

begin "update at the same version keeps the downloaded ibc"
run_setup -- python
rm "$TPL/ibc.cmd"
run_setup IBC_TEMPLATE_URL="file://$WORK/same.tar.gz" IBC_RELEASE_URL=file:///nonexistent -- update
ran_ok
output_lacks "already up to date"
output_lacks "downloading ibc"
check "ibc.cmd back" test -f "$TPL/ibc.cmd"
check "binary kept" cmp -s "$TPL/sdk/bin/$TARGET/ibc" "$STUBS/0.1.0/$TARGET/ibc"
check "checksum kept" test "$(cat "$TPL/sdk/bin/$TARGET/archive.sha256")" = "$SHA"
fresh_template

begin "update from a truncated archive changes nothing"
before=$(snapshot)
run_setup IBC_TEMPLATE_URL="file://$WORK/truncated.tar.gz" -- update
ran_failed
output_has "nothing was changed"
check "workspace unchanged" test "$before" = "$(snapshot)"
check "nothing installed" test ! -e "$H/.ibc"
check "no staging left in the workspace" no_staging_left "$TPL"

begin "update that cannot download"
before=$(snapshot)
run_setup IBC_TEMPLATE_URL="file://$WORK/no-such.tar.gz" -- update
ran_failed
output_has "download failed"
check "workspace unchanged" test "$before" = "$(snapshot)"

begin "update from an archive that is not a template"
mkdir -p "$WORK/other/x"
echo hi >"$WORK/other/x/hello"
(cd "$WORK/other" && tar -czf "$WORK/other.tar.gz" x)
before=$(snapshot)
run_setup IBC_TEMPLATE_URL="file://$WORK/other.tar.gz" -- update
ran_failed
output_has "nothing was changed"
check "workspace unchanged" test "$before" = "$(snapshot)"

begin "update rolls back when the new ibc cannot be downloaded"
run_setup -- python
rm -rf "$H/.ibc"
before=$(snapshot)
run_setup IBC_TEMPLATE_URL="file://$WORK/next-wrapped.tar.gz" IBC_RELEASE_URL="file://$WORK/no-such-release" \
    -- update
fails_cleanly "download failed: file://$WORK/no-such-release/v0.2.0/ibc-0.2.0-$TARGET.tar.gz"
check "old ibc kept" cmp -s "$TPL/sdk/bin/$TARGET/ibc" "$STUBS/0.1.0/$TARGET/ibc"
fresh_template

begin "update to a template without a checksum for this machine changes nothing"
NOSUM="$WORK/nosum/ibc-fighting-template-main"
make_template "$NOSUM" 0.2.0
grep -vF "$TARGET" "$RELEASES/v0.2.0/SHA256SUMS" >"$NOSUM/sdk/SHA256SUMS"
(cd "$WORK/nosum" && tar -czf "$WORK/nosum.tar.gz" ibc-fighting-template-main)
before=$(snapshot)
run_setup IBC_TEMPLATE_URL="file://$WORK/nosum.tar.gz" -- update
fails_cleanly "SHA256SUMS has no checksum for ibc-0.2.0-$TARGET.tar.gz"

begin "update rolls back when a swap fails"
before=$(snapshot)
# sdk/ is swapped last, and a directory without write permission cannot move to another parent, so the
# scripts are already swapped when this fails.
chmod a-w "$TPL/sdk"
run_setup IBC_TEMPLATE_URL="file://$WORK/next-wrapped.tar.gz" -- update
chmod u+w "$TPL/sdk"
ran_failed
output_has "could not replace $TPL/sdk"
check "workspace unchanged" test "$before" = "$(snapshot)"
check "no staging left in the workspace" no_staging_left "$TPL"

begin "update rollback also takes out a file that was not there before"
rm "$TPL/ibc.cmd"
before=$(snapshot)
chmod a-w "$TPL/sdk"
run_setup IBC_TEMPLATE_URL="file://$WORK/next-wrapped.tar.gz" -- update
chmod u+w "$TPL/sdk"
ran_failed
check "workspace unchanged" test "$before" = "$(snapshot)"
check "no ibc.cmd" test ! -e "$TPL/ibc.cmd"

if [ "$FAILED" = 0 ]; then
    rm -rf "$WORK"
    echo "ok: $CASES cases passed under $SETUP_SH"
else
    echo "$FAILED failure(s) in $CASES cases under $SETUP_SH; scratch files kept in $WORK"
    exit 1
fi
