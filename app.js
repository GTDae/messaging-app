// Builds the Express app: a JSON API under /api and the page from public/.
// Everything it needs is passed in, so tests can give it a test database,
// a clock they control and a cheap password hash.
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import { ApiError } from "./lib/errors.js";
import { makeTokens } from "./lib/tokens.js";
import { makeAuth } from "./middleware/auth.js";
import { makeAuthController } from "./controllers/authController.js";
import { makeUserController } from "./controllers/userController.js";
import { makeMessageController } from "./controllers/messageController.js";

const publicDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "public");

export function createApp({ prisma, jwtSecret = process.env.JWT_SECRET, saltRounds, now = () => new Date(), log = console.error }) {
  const app = express();
  const tokens = makeTokens({ secret: jwtSecret });
  const auth = makeAuth(prisma, tokens, now);
  const accounts = makeAuthController({ prisma, tokens, now, saltRounds });
  const users = makeUserController({ prisma, now });
  const messages = makeMessageController({ prisma, now });

  app.use(express.static(publicDir));
  app.use(express.json({ limit: "20kb" }));

  const api = express.Router();
  api.post("/auth/sign-up", accounts.signUp);
  api.post("/auth/log-in", accounts.logIn);
  // Everything below needs a token.
  api.use(auth);
  api.get("/me", users.me);
  api.patch("/me", users.updateMe);
  api.get("/users", users.listUsers);
  api.get("/users/:userId", users.getUser);
  api.get("/conversations", messages.listConversations);
  api.get("/messages/:userId", messages.listMessages);
  api.post("/messages/:userId", messages.sendMessage);
  app.use("/api", api);

  app.use((req, res) => res.status(404).json({ error: "Not found" }));

  // eslint-disable-next-line no-unused-vars
  app.use((error, req, res, next) => {
    if (error.type === "entity.parse.failed") return res.status(400).json({ error: "That is not valid JSON" });
    if (error.type === "entity.too.large") return res.status(413).json({ error: "That request is too big" });
    if (error instanceof ApiError) return res.status(error.status).json({ error: error.message, details: error.details });
    log(error);
    res.status(500).json({ error: "Something went wrong" });
  });

  return app;
}
