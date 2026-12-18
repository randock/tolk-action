import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { spawn } from 'node:child_process'
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { test } from 'node:test'

const hash = bytes => createHash('sha256').update(bytes).digest('hex')
const original = await readFile(new URL('../install.sh', import.meta.url), 'utf8')

async function fixture(t, tty, fault = '') {
  const root = await mkdtemp(join(tmpdir(), 'tolk progress '))
  t.after(() => rm(root, { recursive: true, force: true }))
  const assets = join(root, 'assets')
  const home = join(root, 'home')
  const bin = join(home, '.local/bin')
  await mkdir(assets)
  await mkdir(bin, { recursive: true })
  await writeFile(join(bin, 'tolk'), 'previous install')
  const binary = 'synthetic new executable\n'
  const manifest = `${hash(binary)}  tolk-linux-amd64\n`
  const verifier = `#!/bin/sh
[ "$(cat SHA256SUMS.sigstore.json)" = 'synthetic valid signature' ] || exit 1
printf 'Verified OK\\n' >&2
`
  let script = original.replace(/manifest_digest=\w+/, `manifest_digest=${hash(manifest)}`)
    .replace(/(Linux\/x86_64\) target=linux-amd64; verifier_digest=)\w+/, `$1${hash(verifier)}`)
  await writeFile(join(root, 'install.sh'), script)
  for (const [name, bytes] of Object.entries({ SHA256SUMS: manifest,
    'SHA256SUMS.sigstore.json': 'synthetic valid signature',
    'cosign-linux-amd64': verifier, 'tolk-linux-amd64': binary })) {
    await writeFile(join(assets, name), name === fault ? 'corrupted' : bytes)
  }
  await writeFile(join(root, 'uname'), '#!/bin/sh\ncase "$1" in -s) echo Linux;; -m) echo x86_64;; esac\n', { mode: 0o700 })
  await writeFile(join(root, 'curl'), `#!/bin/sh
set -eu
printf '%s\\n' "$*" >> "$FIXTURE/calls"
url=
output=
for arg do
    output=$url
    url=$arg
done
if [ ! -f "$FIXTURE/started" ]; then
    touch "$FIXTURE/started"
    while [ ! -f "$FIXTURE/release" ]; do sleep 0.02; done
fi
asset=$(basename "$url")
if [ "$asset" = "$DOWNLOAD_FAILURE" ]; then exit 22; fi
cp "$FIXTURE/assets/$asset" "$output"
`, { mode: 0o700 })
  const env = { ...process.env, HOME: home, PATH: root + ':' + process.env.PATH,
    FIXTURE: root, INSTALL_SCRIPT: join(root, 'install.sh'),
    CAPTURE_STDOUT: join(root, 'stdout'), CAPTURE_STATUS: join(root, 'status'),
    DOWNLOAD_FAILURE: fault === 'network' ? 'SHA256SUMS' : '' }
  const command = 'sh "$INSTALL_SCRIPT" > "$CAPTURE_STDOUT"; code=$?; printf "%s\\n" "$code" > "$CAPTURE_STATUS"; exit "$code"'
  const child = tty
    ? spawn('script', process.platform === 'darwin'
      ? ['-q', '/dev/null', 'sh', '-c', command]
      : ['-q', '-e', '-c', command, '/dev/null'], { env, stdio: ['ignore', 'pipe', 'pipe'] })
    : spawn('sh', [env.INSTALL_SCRIPT], { env, stdio: ['ignore', 'pipe', 'pipe'] })
  let out = '', err = ''
  child.stdout.on('data', data => { out += data })
  child.stderr.on('data', data => { err += data })
  const done = new Promise((resolve, reject) => {
    child.once('error', reject)
    child.once('close', code => resolve(code))
  })
  // Prevent a broken early-output assertion from leaving a blocked child.
  const timeout = setTimeout(() => child.kill('SIGKILL'), 10_000)
  t.after(() => { clearTimeout(timeout); child.kill('SIGKILL') })
  for (let n = 0; n < 300; n++) {
    const started = await readFile(join(root, 'started')).then(() => true, () => false)
    if (started && (tty ? out : err).includes('Downloading and checking the release manifest')) break
    await delay(10)
  }
  const early = tty ? out : err
  assert.match(early, /Preparing Tolk v0\.4\.0 for linux-amd64/)
  assert.match(early, /Downloading and checking the release manifest/)
  assert.equal(await readFile(join(bin, 'tolk'), 'utf8'), 'previous install')
  await writeFile(join(root, 'release'), '')
  const exit = await done
  clearTimeout(timeout)
  return { root, bin, binary,
    status: tty ? Number((await readFile(env.CAPTURE_STATUS, 'utf8')).trim()) : exit,
    stdout: tty ? await readFile(env.CAPTURE_STDOUT, 'utf8') : out,
    stderr: tty ? out + err : err,
    calls: (await readFile(join(root, 'calls'), 'utf8')).trim().split('\n') }
}

for (const tty of [false, true]) {
  const mode = tty ? 'TTY' : 'non-TTY'
  test(`${mode}: early progress, verified install and curl display policy`, { timeout: 15_000 }, async t => {
    const f = await fixture(t, tty)
    assert.equal(f.status, 0, f.stderr)
    assert.equal(await readFile(join(f.bin, 'tolk'), 'utf8'), f.binary)
    assert.match(f.stdout, /^Installed Tolk v0\.4\.0 at /)
    assert.doesNotMatch(f.stdout, /tolk installer:|Verified OK/)
    for (const step of ['release signature', 'signature verifier', 'Verifying the signed release',
      'Downloading and checking Tolk v0.4.0', 'Installing Tolk']) assert.ok(f.stderr.includes(step), step)
    assert.equal(f.calls.length, 4)
    for (const [i, args] of f.calls.entries()) {
      assert.ok(args.startsWith('--disable --fail '))
      assert.ok(args.includes('--proto =https --proto-redir =https --output '))
      assert.equal(args.includes('--progress-bar'), tty && i >= 2)
      assert.equal(args.includes('--silent'), !(tty && i >= 2))
    }
    assert.deepEqual(await readdir(f.bin), ['tolk'])
  })
  for (const fault of ['network', 'SHA256SUMS', 'SHA256SUMS.sigstore.json', 'cosign-linux-amd64', 'tolk-linux-amd64']) {
    test(`${mode}: ${fault} failure preserves previous installation`, { timeout: 15_000 }, async t => {
      const f = await fixture(t, tty, fault)
      assert.equal(f.status, fault === 'network' ? 22 : 1, f.stderr)
      assert.equal(f.stdout, '')
      assert.equal(await readFile(join(f.bin, 'tolk'), 'utf8'), 'previous install')
      assert.deepEqual(await readdir(f.bin), ['tolk'])
      assert.ok(!f.stderr.includes('Installing Tolk'))
    })
  }
}
