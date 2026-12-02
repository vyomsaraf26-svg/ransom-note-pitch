const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ROOT = __dirname;
const PORT = Number(process.env.PORT) || 3000;
const rooms = new Map();
const MAX_BODY = 32 * 1024;
const MAX_ROOMS = 2000;
const ROOM_TTL = 24 * 60 * 60 * 1000;
const MIME = { '.html':'text/html; charset=utf-8', '.css':'text/css; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.json':'application/json; charset=utf-8', '.svg':'image/svg+xml', '.png':'image/png', '.jpg':'image/jpeg', '.ico':'image/x-icon' };
const WORDS = ['a','alien','apology','at','baby','because','believe','big','but','cheese','cowboy','definitely','exploding','for','from','grandma','haunted','honestly','in','is','my','of','on','oops','our','probably','secret','the','to','very','with','without','yesterday','your','zombie','moon','taco','lawyer','underwear','scientist','tiny','president','suspiciously','disco','emergency','dramatic','unfortunately','sparkles','mysterious','romance','robot','leftovers','submarine','invisible','birthday','revenge','ferret','taxes','spaceship','muffin','excellent','unicorn','budget','cheating','volcano','spaghetti','surprise','wedding','cursed','literally','somehow','one','more','time','never','ever','please','sir','madam','sirens','trouble','laundry','dinosaur','breakfast','midnight','mom','banana','federal','weather','mermaid'];

function sampleWords() {
  const pool = [...new Set(WORDS)];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, 15);
}

function send(res, status, data, headers = {}) {
  const body = typeof data === 'string' ? data : JSON.stringify(data);
  res.writeHead(status, { 'Content-Type': typeof data === 'string' ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers });
  res.end(body);
}

function getBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', chunk => {
      body += chunk;
      if (body.length > MAX_BODY) { reject(new Error('Request body is too large')); req.destroy(); }
    });
    req.on('end', () => {
      try { resolve(JSON.parse(body || '{}')); }
      catch { reject(new Error('Invalid JSON')); }
    });
    req.on('error', reject);
  });
}

function cleanRooms() {
  const now = Date.now();
  for (const [code, room] of rooms) if (now - room.updatedAt > ROOM_TTL) rooms.delete(code);
  while (rooms.size > MAX_ROOMS) rooms.delete(rooms.keys().next().value);
}

function publicRoom(room) {
  return { code: room.code, words: room.words, players: room.players, submissions: room.submissions, votes: room.votes, phase: room.phase, deadline: room.deadline, round: room.round };
}

function gameAction(input) {
  const { action, code, guestId, name } = input;
  if (action === 'create') {
    let roomCode = '';
    do { roomCode = crypto.randomBytes(3).toString('base64url').replace(/[^A-Z0-9]/gi, '').slice(0, 5).toUpperCase(); } while (roomCode.length < 5 || rooms.has(roomCode));
    const room = { code: roomCode, words: sampleWords(), players: [{ id: String(guestId || crypto.randomUUID()), name: String(name || 'Director Pickles').slice(0, 18), joinedAt: Date.now() }], submissions: [], votes: [], phase: 'lobby', deadline: 0, round: 1, updatedAt: Date.now() };
    rooms.set(roomCode, room);
    return [200, { room: publicRoom(room) }];
  }

  const room = rooms.get(String(code || '').toUpperCase());
  if (!room) return [404, { error: 'Room not found. Room codes only stay active for 24 hours while the Render server is running.' }];

  if (action === 'join') {
    if (room.phase === 'results' || room.phase === 'reveal') return [409, { error: 'That round has started its reveal. Ask the host to start the next round.' }];
    const id = String(guestId || crypto.randomUUID());
    if (!room.players.some(p => p.id === id)) {
      if (room.players.length >= 12) return [409, { error: 'Room is full (12 players max).' }];
      room.players.push({ id, name: String(name || 'Director Pickles').slice(0, 18), joinedAt: Date.now() });
    }
    room.updatedAt = Date.now();
    return [200, { room: publicRoom(room) }];
  }

  if (action === 'get') {
    if (room.phase === 'write' && Date.now() >= room.deadline) room.phase = 'reveal';
    room.updatedAt = Date.now();
    return [200, { room: publicRoom(room) }];
  }
  if (!room.players.some(player => player.id === guestId)) return [403, { error: 'Join this room first.' }];

  if (action === 'start') {
    if (room.players[0]?.id !== guestId) return [403, { error: 'Only the room host can start the round.' }];
    if (room.phase !== 'lobby') return [409, { error: 'This room is not waiting to start a round.' }];
    room.phase = 'write'; room.deadline = Date.now() + 45000; room.updatedAt = Date.now();
    return [200, { room: publicRoom(room) }];
  }
  if (action === 'submit') {
    if (room.phase !== 'write' || Date.now() > room.deadline + 5000) return [409, { error: 'The round has ended.' }];
    const pitch = String(input.pitch || '').trim().slice(0, 500);
    if (!pitch) return [400, { error: 'Pitch cannot be empty.' }];
    const submission = { id: crypto.randomUUID(), guestId, name: String(name || '').slice(0, 18), genre: String(input.genre || 'Excuse').slice(0, 16), pitch, submittedAt: Date.now() };
    const old = room.submissions.findIndex(item => item.guestId === guestId);
    if (old >= 0) room.submissions[old] = submission; else room.submissions.push(submission);
    if (room.submissions.length >= room.players.length || Date.now() >= room.deadline) room.phase = 'reveal';
    room.updatedAt = Date.now();
    return [200, { room: publicRoom(room) }];
  }
  if (action === 'vote') {
    if (room.phase !== 'reveal') return [409, { error: 'Voting is not open yet.' }];
    if (guestId === input.target || !room.submissions.some(item => item.guestId === input.target)) return [400, { error: 'That vote is not valid.' }];
    const old = room.votes.findIndex(vote => vote.guestId === guestId);
    const vote = { guestId, target: input.target };
    if (old >= 0) room.votes[old] = vote; else room.votes.push(vote);
    room.updatedAt = Date.now();
    return [200, { room: publicRoom(room) }];
  }
  if (action === 'results') {
    if (room.phase !== 'reveal' && room.phase !== 'results') return [409, { error: 'The reveal is not ready yet.' }];
    room.phase = 'results'; room.updatedAt = Date.now();
    return [200, { room: publicRoom(room) }];
  }
  if (action === 'next') {
    if (room.players[0]?.id !== guestId) return [403, { error: 'Only the room host can start another round.' }];
    if (room.phase !== 'results') return [409, { error: 'Finish the reveal before starting another round.' }];
    room.words = sampleWords(); room.submissions = []; room.votes = []; room.round += 1; room.phase = 'lobby'; room.deadline = 0; room.updatedAt = Date.now();
    return [200, { room: publicRoom(room) }];
  }
  return [400, { error: 'Unknown game action.' }];
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  if (url.pathname === '/healthz') return send(res, 200, { status: 'ok' });
  if (url.pathname === '/api/game') {
    if (req.method !== 'POST') return send(res, 405, { error: 'POST required.' }, { Allow: 'POST' });
    try {
      const input = await getBody(req);
      cleanRooms();
      const [status, payload] = gameAction(input);
      return send(res, status, payload);
    } catch (error) {
      return send(res, error.message === 'Invalid JSON' ? 400 : 413, { error: error.message });
    }
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed.');
  const pathname = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname);
  const file = path.resolve(ROOT, `.${pathname}`);
  if (!file.startsWith(`${ROOT}${path.sep}`)) return send(res, 403, 'Forbidden.');
  fs.readFile(file, (error, content) => {
    if (error) return send(res, 404, 'Not found.');
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
    res.end(req.method === 'HEAD' ? undefined : content);
  });
});

server.listen(PORT, '0.0.0.0', () => console.log(`Ransom Note Pitch listening on ${PORT}`));

