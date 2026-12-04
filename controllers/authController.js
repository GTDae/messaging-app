import bcrypt from "bcryptjs";
import { ApiError } from "../lib/errors.js";
import { userView } from "../lib/views.js";

const DUMMY_HASH = bcrypt.hashSync("no such user", 10);

export function makeAuthController({ prisma, tokens, now, saltRounds = 10 }) {
  // POST /api/auth/sign-up  { "username", "password" }
  async function signUp(req, res) {
    const username = typeof req.body?.username === "string" ? req.body.username.trim() : "";
    const password = typeof req.body?.password === "string" ? req.body.password : "";
    const details = [];
    if (!/^[A-Za-z0-9_]{3,30}$/.test(username)) details.push({ field: "username", message: "A username is 3 to 30 letters, numbers or underscores" });
    if (password.length < 8) details.push({ field: "password", message: "A password is at least 8 characters" });
    else if (Buffer.byteLength(password) > 72) details.push({ field: "password", message: "A password is at most 72 characters" });
    if (details.length) throw new ApiError(400, "Some fields are not right", details);

    // Usernames are compared without regard to case, so Naledi and naledi
    // cannot both exist and be mistaken for each other.
    const taken = await prisma.user.findFirst({ where: { username: { equals: username, mode: "insensitive" } } });
    if (taken) throw new ApiError(409, "That username is taken");
    try {
      const at = now();
      const user = await prisma.user.create({
        data: { username, passwordHash: await bcrypt.hash(password, saltRounds), displayName: username, createdAt: at, lastSeenAt: at },
      });
      res.status(201).json({ token: tokens.sign(user), user: userView(user, now) });
    } catch (error) {
      if (error.code === "P2002") throw new ApiError(409, "That username is taken");
      throw error;
    }
  }

  // POST /api/auth/log-in  { "username", "password" }
  async function logIn(req, res) {
    const username = typeof req.body?.username === "string" ? req.body.username.trim() : "";
    const password = typeof req.body?.password === "string" ? req.body.password : "";
    const user = username ? await prisma.user.findFirst({ where: { username: { equals: username, mode: "insensitive" } } }) : null;
    // Always compare against some hash, so a wrong username takes as long
    // as a wrong password.
    const match = await bcrypt.compare(password, user ? user.passwordHash : DUMMY_HASH);
    if (!user || !match) throw new ApiError(401, "Wrong username or password");
    res.json({ token: tokens.sign(user), user: userView(user, now) });
  }

  return { signUp, logIn };
}
