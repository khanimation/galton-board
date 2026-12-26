#!/usr/bin/env node
// Lightweight zero-dependency HTTPS + HTTP static server for Galton Board.
// Automatically creates a local self-signed TLS certificate (with your Mac's LAN IP)
// so iPhone Safari can unlock DeviceMotionEvent (tilt & upside-down gravity)!

import http from "node:http";
import https from "node:https";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const HTTPS_PORT = Number(process.env.HTTPS_PORT || 8443);
const HTTP_PORT = Number(process.env.HTTP_PORT || 4173);

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

function getLanIP() {
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === "IPv4" && !net.internal) {
        return net.address;
      }
    }
  }
  return "127.0.0.1";
}

function ensureSelfSignedCert(lanIP) {
  const certDir = path.join(__dirname, ".certs");
  const keyPath = path.join(certDir, "key.pem");
  const certPath = path.join(certDir, "cert.pem");
  const ipTagPath = path.join(certDir, "ip.txt");

  const needsGen =
    !fs.existsSync(keyPath) ||
    !fs.existsSync(certPath) ||
    !fs.existsSync(ipTagPath) ||
    fs.readFileSync(ipTagPath, "utf8").trim() !== lanIP;

  if (needsGen) {
    fs.mkdirSync(certDir, { recursive: true });
    const san = `DNS:localhost,IP:127.0.0.1,IP:${lanIP}`;
    execFileSync(
      "openssl",
      [
        "req",
        "-x509",
        "-newkey",
        "rsa:2048",
        "-nodes",
        "-sha256",
        "-days",
        "365",
        "-subj",
        `/CN=GaltonBoard-${lanIP}`,
        "-addext",
        `subjectAltName=${san}`,
        "-keyout",
        keyPath,
        "-out",
        certPath,
      ],
      { stdio: "ignore" }
    );
    fs.writeFileSync(ipTagPath, lanIP, "utf8");
  }

  return {
    key: fs.readFileSync(keyPath),
    cert: fs.readFileSync(certPath),
  };
}

function requestHandler(req, res) {
  const cleanUrl = (req.url || "/").split("?")[0];
  let relPath = cleanUrl === "/" ? "/index.html" : cleanUrl;
  relPath = path.normalize(relPath).replace(/^(\.\.[/\\])+/, "");

  const fullPath = path.join(__dirname, relPath);
  if (!fullPath.startsWith(__dirname) || fullPath.includes(".certs")) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  fs.readFile(fullPath, (err, data) => {
    if (err) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not found");
      return;
    }
    const ext = path.extname(fullPath);
    res.writeHead(200, {
      "Content-Type": MIME[ext] || "application/octet-stream",
      "Cache-Control": "no-cache",
    });
    res.end(data);
  });
}

const lanIP = getLanIP();

// Start HTTP server (handy for desktop localhost testing)
const httpServer = http.createServer(requestHandler);
httpServer.listen(HTTP_PORT, () => {
  console.log(`Desktop (HTTP):  http://localhost:${HTTP_PORT}`);
});

// Start HTTPS server (required by iPhone Safari for DeviceMotion accelerometer!)
try {
  const tlsOptions = ensureSelfSignedCert(lanIP);
  const httpsServer = https.createServer(tlsOptions, requestHandler);
  httpsServer.listen(HTTPS_PORT, () => {
    console.log(`iPhone  (HTTPS): https://${lanIP}:${HTTPS_PORT}`);
    console.log(
      "\nOn your iPhone (same Wi-Fi):\n" +
        `  1. Open Safari and go to https://${lanIP}:${HTTPS_PORT}\n` +
        '  2. Tap "Show Details" -> "visit this website" to accept the local dev cert\n' +
        '  3. Tap "Enable phone tilt" and turn your iPhone upside down!\n'
    );
  });
} catch (err) {
  console.warn("Could not start HTTPS server:", err.message);
}
