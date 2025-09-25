import express from "express";
import jwt from "jsonwebtoken";
import cors from "cors";
import crypto from "crypto";
import { nanoid } from "nanoid";
import minimaxRouter from "./minimaxRouter.js";

const app = express();
app.use(cors());
app.use(express.json());

// In-memory for demo; swap with DB in production
const invites = new Map(); // inviteId -> { email, role, expiresAt, used, code }
const refreshTokens = new Map(); // userId -> refreshToken

const JWT_ACCESS_SECRET = process.env.JWT_ACCESS_SECRET || "dev_access_secret";
const JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || "dev_refresh_secret";
const APP_URL = process.env.APP_URL || "http://localhost:5173"; // frontend
const INVITE_TTL_MS = 1000 * 60 * 60 * 24 * 3; // 3 days

function signAccessToken(user) {
  return jwt.sign(
    { sub: user.id, email: user.email, role: user.role },
    JWT_ACCESS_SECRET,
    { expiresIn: "30m" }
  );
}

function signRefreshToken(user) {
  const token = jwt.sign({ sub: user.id }, JWT_REFRESH_SECRET, { expiresIn: "30d" });
  refreshTokens.set(user.id, token);
  return token;
}

function auth(requiredRoles = []) {
  return (req, res, next) => {
    const h = req.headers.authorization || "";
    const token = h.startsWith("Bearer ") ? h.slice(7) : null;
    if (!token) return res.status(401).json({ error: "Missing token" });
    try {
      const payload = jwt.verify(token, JWT_ACCESS_SECRET);
      if (requiredRoles.length && !requiredRoles.includes(payload.role)) {
        return res.status(403).json({ error: "Forbidden" });
      }
      req.user = payload;
      next();
    } catch {
      return res.status(401).json({ error: "Invalid token" });
    }
  };
}

// 1) Admin creates an invite (role: viewer | collaborator)
app.post("/api/invites", auth(["admin"]), (req, res) => {
  const { email, role = "viewer" } = req.body;
  if (!email) return res.status(400).json({ error: "Email required" });
  const id = nanoid();
  const code = (Math.random() * 1e6).toFixed(0).padStart(6, "0");
  invites.set(id, {
    email: email.toLowerCase(),
    role,
    expiresAt: Date.now() + INVITE_TTL_MS,
    used: false,
    code,
  });
  const magicToken = jwt.sign({ inviteId: id }, JWT_ACCESS_SECRET, { expiresIn: "3d" });
  const magicLink = `${APP_URL}/accept-invite?token=${magicToken}`;
  // Send email here (or return link for manual share)
  res.json({ inviteId: id, magicLink, code });
});

// 2) Accept invite via magic link (one-time)
app.post("/api/accept-invite", async (req, res) => {
  const { token } = req.body;
  try {
    const { inviteId } = jwt.verify(token, JWT_ACCESS_SECRET);
    const inv = invites.get(inviteId);
    if (!inv) return res.status(400).json({ error: "Invalid invite" });
    if (inv.used) return res.status(400).json({ error: "Invite already used" });
    if (Date.now() > inv.expiresAt) return res.status(400).json({ error: "Invite expired" });

    // Mint user (email as ID for simplicity)
    const user = {
      id: crypto.createHash("sha256").update(inv.email).digest("hex").slice(0, 24),
      email: inv.email,
      role: inv.role,
    };

    inv.used = true;
    const access = signAccessToken(user);
    const refresh = signRefreshToken(user);
    res.json({ accessToken: access, refreshToken: refresh, user });
  } catch {
    res.status(400).json({ error: "Invalid or expired token" });
  }
});

// 3) Accept invite via short code (if email not configured)
app.post("/api/accept-invite-code", (req, res) => {
  const { email, code } = req.body;
  if (!email || !code) return res.status(400).json({ error: "Email and code required" });
  const entry = [...invites.entries()].find(
    ([, v]) => v.email === email.toLowerCase() && v.code === code
  );
  if (!entry) return res.status(400).json({ error: "Invalid email/code" });
  const [inviteId, inv] = entry;
  if (inv.used) return res.status(400).json({ error: "Invite already used" });
  if (Date.now() > inv.expiresAt) return res.status(400).json({ error: "Invite expired" });

  const user = {
    id: crypto.createHash("sha256").update(inv.email).digest("hex").slice(0, 24),
    email: inv.email,
    role: inv.role,
  };
  inv.used = true;
  const access = signAccessToken(user);
  const refresh = signRefreshToken(user);
  res.json({ accessToken: access, refreshToken: refresh, user });
});

// 4) Token refresh
app.post("/api/refresh", (req, res) => {
  const { refreshToken } = req.body;
  if (!refreshToken) return res.status(400).json({ error: "Missing refresh token" });
  try {
    const { sub } = jwt.verify(refreshToken, JWT_REFRESH_SECRET);
    const stored = refreshTokens.get(sub);
    if (stored !== refreshToken) return res.status(401).json({ error: "Invalid refresh token" });
    // You’d fetch user by sub from DB here
    const dummyUser = { id: sub, email: "unknown@blueharlequin", role: "viewer" };
    const access = signAccessToken(dummyUser);
    res.json({ accessToken: access });
  } catch {
    res.status(401).json({ error: "Invalid refresh token" });
  }
});

// 5) Protected example route
app.get("/api/projects", auth(["viewer", "collaborator", "admin"]), (req, res) => {
  res.json([{ id: 1, name: "Monster Castle Laboratory" }]);
});

// 6) Admin-only route example
app.post("/api/publish", auth(["admin"]), (req, res) => {
  res.json({ ok: true, status: "published" });
});

app.use("/api/ai/minimax", minimaxRouter);

const PORT = process.env.PORT || 4000;
app.listen(PORT, () => console.log(`Invite-only auth server running on :${PORT}`));



// Create magic link for an existing invite
app.post("/api/invites/:id/magic-link", auth(["admin"]), (req, res) => {
  const { id } = req.params;
  const invite = invites.get(id);
  if (!invite) return res.status(404).json({ error: "Invite not found" });
  if (invite.used) return res.status(400).json({ error: "Invite already used" });

  const magicToken = jwt.sign({ inviteId: id }, JWT_ACCESS_SECRET, { expiresIn: "3d" });
  const magicLink = `${APP_URL}/accept-invite?token=${magicToken}`;

  // TODO: send via email service here
  res.json({ magicLink });
});



// 7) Sign in with Manus endpoint
app.post("/api/auth/manus", async (req, res) => {
  const { manusToken } = req.body;
  if (!manusToken) return res.status(400).json({ error: "Manus token required" });

  try {
    // In a real scenario, you would verify the manusToken with Manus API
    // For this example, we'll decode it and assume it's valid if it decodes
    const decodedManusToken = jwt.decode(manusToken); // Decode without verification for email extraction

    if (!decodedManusToken || !decodedManusToken.Mail) {
      return res.status(401).json({ error: "Invalid Manus token or missing email" });
    }

    const userEmail = decodedManusToken.Mail.toLowerCase();
    let userRole = "viewer"; // Default role

    // Check if the user is the specified admin
    if (userEmail === "boodikavalkyrie@gmail.com") {
      userRole = "admin";
    } else {
      // For any other email, return 403 as per Postman collection
      return res.status(403).json({ error: "Not authorized via Manus for this email" });
    }

    // Mint user (email as ID for simplicity)
    const user = {
      id: crypto.createHash("sha256").update(userEmail).digest("hex").slice(0, 24),
      email: userEmail,
      role: userRole,
    };

    const access = signAccessToken(user);
    const refresh = signRefreshToken(user);
    res.json({ accessToken: access, refreshToken: refresh, user });

  } catch (error) {
    console.error("Error processing Manus token:", error);
    return res.status(401).json({ error: "Invalid Manus token" });
  }
});

