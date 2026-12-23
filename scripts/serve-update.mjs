import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const apkPath = path.join(rootDir, 'DudManga.apk');
const appJsonPath = path.join(rootDir, 'app.json');
const gradlePath = path.join(rootDir, 'android', 'app', 'build.gradle');
const PORT = Number(process.env.PORT || 8787);

function readVersionInfo() {
  let versionName = '1.2.0';
  let versionCode = 5;
  try {
    const appJson = JSON.parse(fs.readFileSync(appJsonPath, 'utf8'));
    if (appJson?.expo?.version) versionName = String(appJson.expo.version);
  } catch {}
  try {
    const gradle = fs.readFileSync(gradlePath, 'utf8');
    const m = gradle.match(/versionCode\s+(\d+)/);
    if (m) versionCode = Number.parseInt(m[1], 10);
  } catch {}
  return { versionName, versionCode };
}

const server = http.createServer((req, res) => {
  const reqUrl = (req.url || '/').split('?')[0];

  if (reqUrl === '/version.json') {
    const { versionName, versionCode } = readVersionInfo();
    const host = req.headers.host || `127.0.0.1:${PORT}`;
    const payload = JSON.stringify(
      {
        versionCode,
        versionName,
        apkUrl: `http://${host}/DudManga.apk`,
        changelog: `DudManga v${versionName} (build ${versionCode})`,
      },
      null,
      2
    );
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-cache',
    });
    res.end(payload);
    return;
  }

  if (reqUrl === '/DudManga.apk') {
    if (!fs.existsSync(apkPath)) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('DudManga.apk not found');
      return;
    }
    const stat = fs.statSync(apkPath);
    res.writeHead(200, {
      'Content-Type': 'application/vnd.android.package-archive',
      'Content-Length': stat.size,
      'Content-Disposition': 'attachment; filename="DudManga.apk"',
    });
    fs.createReadStream(apkPath).pipe(res);
    return;
  }

  res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('DudManga Update Server: /version.json | /DudManga.apk');
});

server.listen(PORT, '0.0.0.0', () => {
  const { versionName, versionCode } = readVersionInfo();
  console.log(`DudManga Update Server ready (v${versionName} / build ${versionCode})`);
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) {
        console.log(`  Wi-Fi URL: http://${net.address}:${PORT}/version.json`);
      }
    }
  }
  console.log(`  Local URL: http://127.0.0.1:${PORT}/version.json`);
});
