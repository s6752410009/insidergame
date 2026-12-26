#!/usr/bin/env node
// Each suite owns a separate temporary data directory. Never inherit a live DB or target URL.
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const groups = {
    rules: [ ['smoke-page-values'], ['smoke-fonts'], ['smoke-releases'], ['smoke-display-text'], ['smoke-dice-engine'], ['smoke-dummy-engine'], ['smoke-coup-engine'], ['smoke-poker-engine'], ['smoke-setthi-engine'], ['smoke-liardice-engine'], ['smoke-mystery-cases'], ['smoke-mystery-engine'], ['smoke-mystery-pool'], ['smoke-mystery-generator'], ['smoke-mystery-portraits'], ['smoke-mystery-text'], ['smoke-party-engine'], ['smoke-undercover-audit'], ['test-avatar-art'], ['smoke-content-memory'], ['smoke-save-queue'], ['smoke-room-persist-mongo'], ['smoke-room-memory'], ['smoke-activity-trim'], ['smoke-season-change'], ['smoke-backup'], ['smoke-activity-daily'], ['smoke-activity-archive'], ['smoke-admin-plays'], ['smoke-liar-engine'], ['smoke-server-logs'], ['smoke-admin-analytics'], ['smoke-release-gate'], ['smoke-slave'], ['smoke-slave-records'], ['smoke-game-cues'], ['test-blackmarket-engine'], ['smoke-blackmarket-strategy'], ['smoke-stats-history'], ['smoke-colorcards-engine'], ['smoke-traffic-engine'], ['smoke-market-engine'], ['smoke-solo-store'], ['smoke-soi-save'], ['smoke-soi-engine'], ['smoke-soi-art'] ],
    integration: [ ['smoke-page-errors'], ['smoke-health'], ['smoke-small-counters'], ['smoke-names-and-quotes'], ['smoke-accounts'], ['smoke-room-doors'], ['smoke-limits'], ['smoke-dummy-play'], ['smoke-liardice-play'], ['smoke-dice-play'], ['smoke-mystery-play'], ['smoke-mystery-bots'], ['smoke-sweep-removal'], ['smoke-broken-room'], ['smoke-data-start'], ['smoke-data-load'], ['smoke-data-save'], ['smoke-data-season'], ['smoke-data-accounts'], ['smoke-data-delete'], ['smoke-data-handover'], ['smoke-data-lease'], ['smoke-admin-startup'], ['smoke-admin-live'], ['smoke-guest-cleanup'], ['smoke-delete-player'], ['smoke-added-words'], ['smoke-admin-perf'], ['smoke-slave-history-e2e'], ['smoke-slave-history-e2e', { SLAVE_HISTORY_ENV: 'staging' }],
        ['smoke-blackmarket-flow'], ['smoke-blackmarket-bots'], ['smoke-party-bots'], ['smoke-avalon-bots'], ['smoke-undercover-bots'], ['smoke-spyfall-bots'], ['smoke-insider-bots'], ['smoke-codenames-bots'], ['smoke-wavelength-bots'], ['smoke-drawguess-bots'], ['integration-blackmarket-stats'], ['smoke-admin-reveal'], ['smoke-endgame-rematch'], ['smoke-endgame-rematch-fail'],
        ['smoke-change-game'], ['smoke-codenames-play'], ['smoke-wavelength-play'], ['smoke-colorcards-play'], ['smoke-traffic-api'], ['smoke-market-api'], ['smoke-soi-api', { SOLO_PREVIEW: 'soi' }] ],
    'slave-browser': [ ['smoke-slave-ux'], ['smoke-slave-tools'], ['smoke-slave-play'] ],
    'website-browser': [ ['browser-admin-health'], ['browser-fonts'], ['browser-dummy-mobile'], ['browser-liardice-mobile'], ['browser-poker-history'], ['browser-dice-mobile'], ['browser-mystery-mobile'], ['browser-party-play'], ['browser-codenames-bots-lobby'], ['browser-setthi-boot'], ['smoke-player-profile'], ['smoke-player-profile-browser'], ['smoke-profile-history'], ['smoke-admin-insights-browser'], ['smoke-admin-logs-browser'], ['smoke-admin-tables-browser'], ['browser-accounts'], ['browser-room-doors', 'browser-page-notices', 'browser-lobby-chat'], ['browser-headers'], ['browser-play-flow'], ['browser-room-ux'], ['browser-chat-desktop', { CHAT_PART: '1/2' }], ['browser-chat-desktop', { CHAT_PART: '2/2' }], ['browser-leaderboard-rank'], ['browser-blackmarket-board'], ['smoke-seo'],
        ['smoke-coup-rules'], ['smoke-admin-coup'], ['smoke-wavelength-browser'], ['smoke-wavelength-teams-browser'], ['browser-avalon-ux'], ['browser-colorcards'], ['browser-bots-mobile'], ['browser-bots-mobile', { BOTS_MOBILE_MODE: 'werewolf' }], ['browser-traffic-mobile'], ['browser-soi-mobile'], ['browser-soi-save'], ['browser-market-mobile'], ['browser-market-world'], ['browser-market-deploy'], ['browser-traffic-save'] ]
};
const requested = process.argv.slice(2);
const selected = requested.length ? requested : Object.keys(groups);
if (selected.some(group => !groups[group])) throw new Error('Unknown release test group: ' + selected.join(', '));
const artifacts = path.resolve(process.env.TEST_ARTIFACT_DIR || path.join(root, 'test-artifacts'));
fs.mkdirSync(artifacts, { recursive: true });
const env = { ...process.env, NODE_ENV: 'test', MONGO_URL: '', MONGODB_URI: '', TEST_MONGO_URL: '', DAILY_TEST_MONGO_URL: '', ALLOW_LEGACY_SOCKET_IDENTITY: '1', TEST_ARTIFACT_DIR: artifacts };
for (const key of ['GAME_DATA_DIR', 'SMOKE_USE_REAL_DATA', 'BASE_URL', 'SLAVE_HISTORY_APP_ROOT', 'PLAY_FLOW_MODES', 'SHOT_DIR', 'APP_ENV']) delete env[key];
let active;
function kill() { if (active) { try { process.kill(-active.pid, 'SIGKILL'); } catch (_) {} } }
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => { kill(); process.exit(1); });
async function run(group, [name, overrides = {}], index) {
    console.log('\nRunning ' + group + ' / ' + name + (overrides.SLAVE_HISTORY_ENV ? ' (staging)' : '') + (overrides.BOTS_MOBILE_MODE ? ' (' + overrides.BOTS_MOBILE_MODE + ')' : ''));
    const log = fs.createWriteStream(path.join(artifacts, group + '-' + index + '-' + name + '.log'));
    await new Promise((resolve, reject) => {
        const child = spawn(process.execPath, [path.join(root, 'scripts', name + '.js')], {
            cwd: root, env: { ...env, ...overrides }, detached: true, stdio: ['ignore', 'pipe', 'pipe']
        });
        active = child;
        for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { process.stdout.write(chunk); log.write(chunk); });
        let timedOut = false;
        const timeout = setTimeout(() => { timedOut = true; kill(); }, 8 * 60 * 1000);
        child.once('error', error => { clearTimeout(timeout); log.end(); active = null; reject(error); });
        child.once('close', (code, signal) => {
            clearTimeout(timeout); kill(); active = null; log.end();
            if (code === 0 && !timedOut) resolve();
            else reject(new Error(name + ': ' + (timedOut ? 'timed out' : 'exit ' + code + ' ' + (signal || ''))));
        });
    });
}
(async () => {
    for (const group of selected) for (const [index, suite] of groups[group].entries()) await run(group, suite, index);
    console.log('Release tests passed: ' + selected.join(', '));
})().catch(error => { console.error(error); process.exitCode = 1; });
