const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const jwt = require("jsonwebtoken");
const cookieParser = require("cookie-parser");
const cors = require("cors");
const { OAuth2Client } = require("google-auth-library");
require("dotenv").config();

const app = express();
const server = http.createServer(app);

const FRONTEND_URL = process.env.FRONTEND_URL || "http://localhost:3000";
const PORT = process.env.PORT || 3001;
const CLIENT_ID = process.env.GOOGLE_CLIENT_ID;
const CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET;
const REDIRECT_URI = process.env.OAUTH_REDIRECT_URI;
const JWT_SECRET = process.env.JWT_SECRET || "cambia-esto";

// Socket.io con CORS
const io = new Server(server, {
  cors: {
    origin: FRONTEND_URL,
    credentials: true,
  },
});

// Middlewares
app.use(cors({ origin: FRONTEND_URL, credentials: true }));
app.use(cookieParser());
app.use(express.json());

// Cliente OAuth de Google
const oauth2Client = new OAuth2Client(CLIENT_ID, CLIENT_SECRET, REDIRECT_URI);

// In-memory store (simple para el examen)
const wordsMap = new Map(); // palabra -> conteo

// ---------- AUTH GOOGLE ----------
app.get("/auth/google", (req, res) => {
  const url = oauth2Client.generateAuthUrl({
    access_type: "offline",
    prompt: "consent",
    scope: ["openid", "profile", "email"],
  });
  return res.redirect(url);
});

app.get("/auth/google/callback", async (req, res) => {
  try {
    const code = req.query.code;
    const { tokens } = await oauth2Client.getToken(code);
    const ticket = await oauth2Client.verifyIdToken({
      idToken: tokens.id_token,
      audience: CLIENT_ID,
    });
    const payload = ticket.getPayload();

    // Creamos JWT para la sesión (cookie HttpOnly)
    const token = jwt.sign(
      {
        sub: payload.sub,
        name: payload.name,
        email: payload.email,
        picture: payload.picture,
      },
      JWT_SECRET,
      { expiresIn: "2h" }
    );

    res.cookie("token", token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
    });

    // Redirigimos al frontend
    return res.redirect(FRONTEND_URL);
  } catch (err) {
    console.error("OAuth callback error:", err);
    return res.status(500).send("Error en autenticación");
  }
});

// ---------- JWT MIDDLEWARE ----------
function authMiddleware(req, res, next) {
  const token = req.cookies?.token;
  if (!token) return res.status(401).json({ error: "No autorizado" });
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    return res.status(401).json({ error: "Token inválido" });
  }
}

// Perfil protegido
app.get("/api/profile", authMiddleware, (req, res) => {
  res.json({ user: req.user });
});

// Token corto para Socket (evita leer cookie HttpOnly desde el cliente)
app.get("/api/socket-token", authMiddleware, (req, res) => {
  const socketToken = jwt.sign(
    { sub: req.user.sub, name: req.user.name },
    JWT_SECRET,
    { expiresIn: "5m" }
  );
  res.json({ socketToken });
});

// Lista de palabras actual (protegida, útil para debug/SEO luego)
app.get("/api/words", authMiddleware, (_req, res) => {
  const list = Array.from(wordsMap.entries()).map(([text, count]) => ({
    text,
    count,
  }));
  list.sort((a, b) => b.count - a.count);
  res.json({ words: list });
});

// ---------- SOCKET.IO ----------
io.use((socket, next) => {
  try {
    const token = socket.handshake.auth?.token;
    if (!token) return next(new Error("No autorizado"));
    socket.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    next(new Error("No autorizado"));
  }
});

io.on("connection", (socket) => {
  // Enviar estado inicial
  const list = Array.from(wordsMap.entries()).map(([text, count]) => ({
    text,
    count,
  }));
  list.sort((a, b) => b.count - a.count);
  socket.emit("words:init", list);

  // Escuchar nuevas palabras
  socket.on("word:new", (payload) => {
    if (!payload) return;
    const raw = String(payload.text || payload).trim();
    if (!raw) return;

    // Normalización simple
    const text = raw.slice(0, 32); // límite de 32 chars
    const prev = wordsMap.get(text) || 0;
    const nextCount = prev + 1;
    wordsMap.set(text, nextCount);

    const updated = Array.from(wordsMap.entries()).map(([t, c]) => ({
      text: t,
      count: c,
    }));
    updated.sort((a, b) => b.count - a.count);
    io.emit("words:update", updated);
  });

  socket.on("disconnect", () => {});
});

// ---------- START ----------
server.listen(PORT, () => {
  console.log(`Backend escuchando en http://localhost:${PORT}`);
});
