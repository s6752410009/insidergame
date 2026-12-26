#!/usr/bin/env node
/** Site admins can join other people's rooms as real players, and Ghost observers receive a live god-view snapshot. */
require('./isolateTestData');
const assert = require('node:assert/strict');
const http = require('node:http');
const net = require('node:net');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { io } = require('socket.io-client');
const ROOT = path.join(__dirname, '..');
const ADMIN_PASSWORD = 'local-admin-play-' + randomUUID();
let checks = 0, child, base, output = '';
const sockets = new Set();
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
function ok(value, message) { assert.ok(value, message); checks += 1; }
async function wait(predicate, label, timeout = 20000) {
    const end = Date.now() + timeout;
    while (Date.now() < end) { const value = await predicate(); if (value) return value; await delay(25); }
    throw new Error('Timeout: ' + label + '\n' + output.slice(-2000));
}
function request(method, route, body = '', headers = {}) {
    return new Promise((resolve, reject) => {
        const req = http.request(new URL(route, base), { method, headers }, res => {
            let text = ''; res.setEncoding('utf8');
            res.on('data', chunk => { text += chunk; });
            res.on('end', () => resolve({ status:res.statusCode, headers:res.headers, body:text }));
        });
        req.on('error', reject); if (body) req.write(body); req.end();
    });
}
function ack(socket, event, data = {}) {
    return new Promise((resolve, reject) => socket.timeout(12000).emit(event, data, (error, result) => error ? reject(error) : resolve(result)));
}
async function freePort() {
    const server = net.createServer();
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
    const number = server.address().port; await new Promise(resolve => server.close(resolve)); return number;
}
async function boot() {
    const number = await freePort();
    base = 'http://127.0.0.1:' + number;
    child = spawn(process.execPath, [path.join(ROOT, 'app.js')], {
        cwd:ROOT, env:{ ...process.env, PORT:String(number), NODE_ENV:'test', MONGO_URL:'', MONGODB_URI:'', ADMIN_PASSWORD, ALLOW_LEGACY_SOCKET_IDENTITY:'1', INSIDER_DEV_FAST:'0' },
        stdio:['ignore', 'pipe', 'pipe']
    });
    child.stdout.on('data', chunk => { output += chunk; });
    child.stderr.on('data', chunk => { output += chunk; });
    await wait(() => output.includes('Server started on port ' + number), 'application startup');
}
async function stop() {
    if (!child || child.exitCode !== null) return;
    const current = child;
    await new Promise(resolve => { const t = setTimeout(() => { current.kill('SIGKILL'); resolve(); }, 6000); current.once('exit', () => { clearTimeout(t); resolve(); }); current.kill('SIGTERM'); });
}
async function connect(id) {
    const socket = io(base, { transports:['websocket'], forceNew:true, reconnection:false });
    sockets.add(socket);
    const client = { id, socket, events:[] };
    socket.onAny((event, payload) => client.events.push({ event, payload }));
    await wait(() => socket.connected, 'socket connection');
    if (id) { socket.emit('initPlayer', id); await delay(100); }
    return client;
}
const latest = (client, event, test = () => true) => [...client.events].reverse().find(e => e.event === event && test(e.payload))?.payload;
async function dashboardAdmin() {
    const login = await request('POST', '/admin/login', 'password=' + encodeURIComponent(ADMIN_PASSWORD), { 'content-type':'application/x-www-form-urlencoded' });
    const cookie = (login.headers['set-cookie'] || []).map(v => v.split(';')[0]).join('; ');
    const page = await request('GET', '/admin', '', { cookie });
    const token = (/const adminToken = ["']([^"']+)["']/.exec(page.body) || [])[1];
    const client = await connect();
    ok((await ack(client.socket, 'admin_authenticate', { token })).success, 'dashboard admin socket authenticates');
    return client;
}
function bind(client, roomId) { client.socket.emit('setRoom', { roomId, playerId:client.id }); client.socket.emit('werewolf_requestState', { roomId, playerId:client.id }); }
async function persisted(id) {
    // createRoom persists the identity; leaving immediately frees it for the real test rooms.
    const client = await connect(id);
    const made = await ack(client.socket, 'createRoom', { playerId:id, name:'seed ' + id.slice(0, 4), gameMode:'insider' });
    ok(made.success, 'seed identity persisted');
    await ack(client.socket, 'leaveRoom', { roomId:made.roomId, playerId:id }).catch(() => null);
    client.socket.disconnect(); sockets.delete(client.socket);
    return connect(id);
}

async function main() {
    await boot();
    const dash = await dashboardAdmin();
    const host = await persisted(randomUUID());
    const others = [await persisted(randomUUID()), await persisted(randomUUID()), await persisted(randomUUID())];
    const siteAdmin = await persisted(randomUUID());
    ok((await ack(dash.socket, 'admin_setSiteAdmin', { playerId:siteAdmin.id, isSiteAdmin:true })).success, 'grant site admin');

    const created = await ack(host.socket, 'createRoom', { playerId:host.id, name:'Admin plays', gameMode:'werewolf', maxPlayers:6, roundTime:1, werewolfRoles:['werewolf', 'seer', 'doctor'] });
    ok(created.success, 'host creates werewolf room');
    const roomId = created.roomId; bind(host, roomId);
    for (const p of others) { ok((await ack(p.socket, 'joinRoom', { roomId, playerId:p.id })).success, 'player joins'); bind(p, roomId); }

    // 1) Site admin joins someone else's waiting room as a real player (not Ghost).
    const join = await ack(siteAdmin.socket, 'joinRoom', { roomId, playerId:siteAdmin.id });
    ok(join.success && !join.observer, 'site admin joins a waiting room as a real player');
    bind(siteAdmin, roomId);
    const lobbyPage = await request('GET', '/room/' + roomId + '?playerId=' + encodeURIComponent(siteAdmin.id));
    ok(lobbyPage.status === 200, 'site admin member sees the room lobby, not a Ghost redirect (got ' + lobbyPage.status + ' ' + (lobbyPage.headers.location || '') + ')');

    // Explicit Ghost choice still works for a waiting room.
    const ghostChoice = await ack(siteAdmin.socket, 'joinRoom', { roomId, playerId:siteAdmin.id, observe:true });
    ok(ghostChoice.success, 'explicit observe request answers');

    const start = await ack(host.socket, 'startGameFromLobby', { roomId });
    ok(start.success, 'host starts game with the site admin seated (' + JSON.stringify(start) + ')');
    const adminRole = await wait(() => latest(siteAdmin, 'werewolfState', s => s?.roomId === roomId && s.playerRole?.id), 'site admin receives own role');
    ok(adminRole.playerRole.id, 'site admin plays with a real role');
    const gamePage = await request('GET', '/game/' + roomId + '?playerId=' + encodeURIComponent(siteAdmin.id));
    ok(gamePage.status === 200, 'site admin opens the real board');

    // 2) Another site admin who is not seated falls back to Ghost because the game is in progress.
    const lateAdmin = await persisted(randomUUID());
    ok((await ack(dash.socket, 'admin_setSiteAdmin', { playerId:lateAdmin.id, isSiteAdmin:true })).success, 'grant second site admin');
    const late = await ack(lateAdmin.socket, 'joinRoom', { roomId, playerId:lateAdmin.id });
    ok(late.success && late.observer, 'unseated site admin is sent to Ghost while the game runs');

    // 3) Ghost receives a pushed, detailed god-view snapshot without polling.
    const observed = await ack(lateAdmin.socket, 'admin_observeRoom', { roomId });
    ok(observed.success, 'ghost observe succeeds');
    ok(observed.snapshot && Array.isArray(observed.snapshot.players) && observed.snapshot.players.length === 5, 'snapshot lists the five seated players');
    ok(observed.snapshot.players.every(p => p.role), 'god view shows every player role');
    ok(observed.snapshot.state && typeof observed.snapshot.state === 'object', 'snapshot carries the raw game state');
    ok(!JSON.stringify(observed.snapshot).match(/recoveryCode|googleSub|password/), 'snapshot leaks no credentials');
    const dropped = others[2];
    dropped.socket.disconnect();
    const pushed = await wait(() => latest(lateAdmin, 'admin_observerState', s => s?.roomId === roomId && s.players.some(p => p.playerId === dropped.id && !p.online)), 'live observer push after a player drops', 8000);
    ok(pushed.players.length === 5 && pushed.players.every(p => p.role), 'live push carries the god view within a second of the change');
    const seatedGhost = await connect(siteAdmin.id);
    ok(!(await ack(seatedGhost.socket, 'admin_observeRoom', { roomId })).success, 'a seated admin cannot open god view of their own game');
    ok(!observed.room.players.some(p => p.playerId === lateAdmin.id), 'ghost never takes a seat');

    // 4) Ordinary players cannot observe.
    ok(!(await ack(others[0].socket, 'admin_observeRoom', { roomId })).success, 'ordinary player cannot observe');
    ok((await ack(dash.socket, 'admin_setSiteAdmin', { playerId:lateAdmin.id, isSiteAdmin:false })).success, 'revoke second site admin');
    const before = lateAdmin.events.length;
    await delay(2500);
    ok(!lateAdmin.events.slice(before).some(e => e.event === 'admin_observerState'), 'revoked admin stops receiving live god view');

    console.log(JSON.stringify({ ok:true, checks }));
}
main().catch(error => { console.error(error.stack || error.message); process.exitCode = 1; }).finally(async () => {
    for (const s of sockets) s.disconnect();
    await stop();
});
