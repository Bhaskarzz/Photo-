import express from 'express';
import http from 'http';
import { Server } from 'socket.io';
import multer from 'multer';
import os from 'os';
import fs from 'fs';
import path from 'path';
import QRCode from 'qrcode';

const PORT = Number(process.env.PORT || 3000);
const SESSION_TIMEOUT = Number(process.env.SESSION_TIMEOUT || 3600) * 1000;
const MAX_UPLOAD_MB = Number(process.env.MAX_UPLOAD_MB || 15);
const MAX_PHOTO_RESOLUTION = Number(process.env.MAX_PHOTO_RESOLUTION || 2200);
const sessionsRoot = path.join(process.cwd(), 'sessions');
fs.mkdirSync(sessionsRoot, { recursive: true });

type Participant = { id: string; role: 'host' | 'guest'; name: string; online: boolean };
type Shot = { shot: number; you?: string; partner?: string; mode?: 'live' | 'upload' | 'mixed' };
type Booth = { code: string; createdAt: number; updatedAt: number; shotCount: number; participants: Record<string, Participant>; shots: Shot[]; editorState: unknown };
const booths = new Map<string, Booth>();
const roomPath = (code: string) => path.join(sessionsRoot, code);
const metaPath = (code: string) => path.join(roomPath(code), 'metadata.json');
const save = (booth: Booth) => { booth.updatedAt = Date.now(); fs.mkdirSync(roomPath(booth.code), { recursive: true }); fs.writeFileSync(metaPath(booth.code), JSON.stringify(booth, null, 2)); };
const emitRoom = (io: Server, booth: Booth) => io.to(booth.code).emit('room:update', booth);
const makeCode = () => Array.from({ length: 5 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random()*32)]).join('');
const lanIp = () => Object.values(os.networkInterfaces()).flat().find((n:any) => n && n.family === 'IPv4' && !n.internal)?.address || 'localhost';

const app = express();
app.use(express.json({ limit: `${MAX_UPLOAD_MB}mb` }));
app.use('/uploads', express.static(sessionsRoot));
const storage = multer.diskStorage({ destination: (req, _file, cb) => { const code = String(req.params.code || '').toUpperCase(); fs.mkdirSync(roomPath(code), { recursive: true }); cb(null, roomPath(code)); }, filename: (req, file, cb) => cb(null, `${Date.now()}-${Math.random().toString(36).slice(2)}${path.extname(file.originalname) || '.jpg'}`) });
const upload = multer({ storage, limits: { fileSize: MAX_UPLOAD_MB * 1024 * 1024 }, fileFilter: (_req, file, cb) => cb(null, /^image\//.test(file.mimetype)) });

app.get('/api/config', async (_req, res) => { const url = `http://${lanIp()}:${PORT}`; res.json({ port: PORT, networkUrl: url, qr: await QRCode.toDataURL(url), privacy: 'Your photos stay on your local booth.', maxUploadMb: MAX_UPLOAD_MB, maxPhotoResolution: MAX_PHOTO_RESOLUTION, exportFormats: ['jpg','png'] }); });
app.post('/api/rooms', (_req, res) => { let code = makeCode(); while (booths.has(code)) code = makeCode(); const booth: Booth = { code, createdAt: Date.now(), updatedAt: Date.now(), shotCount: 4, participants: {}, shots: [], editorState: {} }; booths.set(code, booth); save(booth); res.json(booth); });
app.get('/api/rooms/:code', (req, res) => { const booth = booths.get(String(req.params.code).toUpperCase()); if (!booth) return res.status(404).json({ message: 'Booth not found or expired.' }); res.json(booth); });
app.delete('/api/rooms/:code', (req, res) => { const code = String(req.params.code).toUpperCase(); booths.delete(code); fs.rmSync(roomPath(code), { recursive: true, force: true }); res.json({ ok: true }); });
app.post('/api/rooms/:code/upload', upload.single('photo'), (req, res) => { const code = String(req.params.code).toUpperCase(); const booth = booths.get(code); if (!booth || !req.file) return res.status(400).json({ message: 'Upload failed. Check the room and image file.' }); const shotNo = Number(req.body.shot || 1); const side = req.body.side === 'partner' ? 'partner' : 'you'; let shot = booth.shots.find(s => s.shot === shotNo); if (!shot) booth.shots.push(shot = { shot: shotNo, mode: 'upload' }); (shot as any)[side] = `/uploads/${code}/${req.file.filename}`; shot.mode = shot.you && shot.partner ? 'mixed' : 'upload'; save(booth); io.to(code).emit('room:update', booth); res.json({ url: (shot as any)[side], booth }); });

const server = http.createServer(app); const io = new Server(server, { cors: { origin: '*' } });
io.on('connection', socket => {
  socket.on('room:join', ({ code, name, create }) => { code = String(code||'').toUpperCase(); let booth = booths.get(code); if (!booth && create) { booth = { code, createdAt: Date.now(), updatedAt: Date.now(), shotCount: 4, participants: {}, shots: [], editorState: {} }; booths.set(code, booth); } if (!booth) return socket.emit('room:error', 'Room not found. Ask your partner for the code again.'); const role = Object.values(booth.participants).some(p => p.role === 'host') ? 'guest' : 'host'; booth.participants[socket.id] = { id: socket.id, role, name: name || (role === 'host' ? 'You' : 'Partner'), online: true }; socket.join(code); save(booth); emitRoom(io, booth); });
  socket.on('room:name', ({ code, name }) => { const b=booths.get(String(code).toUpperCase()); if (b?.participants[socket.id]) { b.participants[socket.id].name = name || b.participants[socket.id].name; save(b); emitRoom(io,b); } });
  socket.on('room:shotCount', ({ code, shotCount }) => { const b=booths.get(String(code).toUpperCase()); if (b) { b.shotCount = [2,3,4,6].includes(shotCount) ? shotCount : 4; save(b); emitRoom(io,b); } });
  socket.on('capture:start', ({ code, shot }) => { io.to(String(code).toUpperCase()).emit('capture:countdown', { shot, startsAt: Date.now()+500, sequence: ['READY?','3','2','1','FLASH!'] }); });
  socket.on('editor:update', ({ code, editorState }) => { const b=booths.get(String(code).toUpperCase()); if (b) { b.editorState = editorState; save(b); socket.to(b.code).emit('editor:update', editorState); } });
  socket.on('disconnect', () => { for (const b of booths.values()) if (b.participants[socket.id]) { b.participants[socket.id].online=false; save(b); emitRoom(io,b); } });
});
setInterval(() => { const now=Date.now(); for (const b of booths.values()) if (now-b.updatedAt>SESSION_TIMEOUT) { booths.delete(b.code); fs.rmSync(roomPath(b.code), { recursive:true, force:true }); } }, 60_000);
server.listen(PORT, '0.0.0.0', () => { const url=`http://${lanIp()}:${PORT}`; console.log(`━━━━━━━━━━━━━━━━━━━━━━━━\n       RETRO BOOTH\n━━━━━━━━━━━━━━━━━━━━━━━━\n\nLocal:\nhttp://localhost:${PORT}\n\nNetwork:\n${url}\n\nScan/connect your phone on the same Wi‑Fi.\n━━━━━━━━━━━━━━━━━━━━━━━━`); });
