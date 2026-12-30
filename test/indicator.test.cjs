const assert = require("node:assert/strict")
const { spawn } = require("node:child_process")
const { once } = require("node:events")
const { chmodSync, copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } = require("node:fs")
const { tmpdir } = require("node:os")
const { join } = require("node:path")
const { test } = require("node:test")
const { setTimeout: delay } = require("node:timers/promises")
const { runInNewContext } = require("node:vm")

const source = readFileSync(join(__dirname, "../gui/init.js"), "utf8")

function signal() {
  let listener
  return {
    Connect(callback) { listener = callback },
    fire() { listener() },
  }
}

function launch(t, windows) {
  const directory = mkdtempSync(join(tmpdir(), "cinnamon-busy-"))
  const xprop = join(directory, "xprop")
  copyFileSync(join(__dirname, "fixtures/xprop"), xprop)
  chmodSync(xprop, 0o700)
  writeFileSync(join(directory, "windows"), windows)

  const sandbox = { module: {}, require: () => ({ defineWindow: (setup) => setup }) }
  runInNewContext(source, sandbox)

  const sessionsChanged = signal()
  const tabsChanged = signal()
  const disposing = signal()
  let sessions = []
  let child

  async function dispose() {
    if (!child || child.exitCode !== null || child.signalCode !== null) return
    const exited = once(child, "exit")
    disposing.fire()
    await exited
  }

  t.after(async () => {
    await dispose()
    rmSync(directory, { recursive: true })
  })

  const services = {
    Sessions: { Open: () => sessions, Changed: sessionsChanged },
    Tabs: { Changed: tabsChanged },
    Process: {
      Spawn(spec) {
        child = spawn(spec.program, spec.args, {
          env: {
            PATH: `${directory}:/usr/bin:/bin`,
            TEST_ROOT: directory,
            TEST_PID: String(process.pid),
            XDG_CURRENT_DESKTOP: "X-Cinnamon",
            XDG_SESSION_TYPE: "x11",
            XDG_RUNTIME_DIR: directory,
            DISPLAY: ":test",
          },
          stdio: ["pipe", "ignore", "inherit"],
        })
        child.stdin.write(spec.stdin)
        return {
          Running: () => child.exitCode === null,
          Write(text, close) {
            if (close) child.stdin.end(text)
            else child.stdin.write(text)
          },
        }
      },
    },
  }
  sandbox.module.exports({ GetService: (name) => services[name], Disposing: disposing })

  return {
    dispose,
    property: (window) => join(directory, window),
    setSessions(statuses, event = sessionsChanged) {
      sessions = statuses.map((status) => ({ status }))
      event.fire()
    },
    tabsChanged,
  }
}

async function waitFor(check) {
  for (let attempt = 0; attempt < 120; attempt++) {
    if (check()) return
    await delay(25)
  }
  assert.ok(check(), "Timed out waiting for an indicator update")
}

test("pulses while any open session works and stops when the working tab closes", async (t) => {
  const plugin = launch(t, "0x1, 0x3")
  const overlay = plugin.property("0x1")
  const trace = plugin.property("0x1.log")
  const frames = () => existsSync(trace) ? readFileSync(trace, "utf8").trim().split("\n") : []

  plugin.setSessions(["busy", "waiting-permission"])
  await waitFor(() => frames().length >= 9)
  assert.deepEqual(frames().slice(0, 9), ["18", "26", "34", "42", "50", "58", "66", "58", "50"])
  assert.equal(existsSync(plugin.property("0x3")), false)

  plugin.setSessions(["waiting-question"], plugin.tabsChanged)
  await waitFor(() => !existsSync(overlay))
  const stopped = frames().length
  await delay(300)
  assert.equal(frames().length, stopped)

  plugin.setSessions(["busy"])
  await waitFor(() => existsSync(overlay))
  await plugin.dispose()
  assert.equal(existsSync(overlay), false)
})

test("leaves unrelated and ambiguous windows untouched", async (t) => {
  const plugin = launch(t, "0x1, 0x2, 0x3")

  plugin.setSessions(["busy"])
  await plugin.dispose()

  for (const window of ["0x1", "0x2", "0x3"]) {
    assert.equal(existsSync(plugin.property(window)), false)
  }
})

test("does not remove an overlay that was replaced externally", async (t) => {
  const plugin = launch(t, "0x1")
  const overlay = plugin.property("0x1")

  plugin.setSessions(["busy"])
  await waitFor(() => existsSync(overlay))
  writeFileSync(overlay, "91\n")
  await delay(300)
  await plugin.dispose()

  assert.equal(readFileSync(overlay, "utf8").trim(), "91")
})
