// What the API says about users and messages. A password hash never leaves.
import { ONLINE_FOR_MS } from "../middleware/auth.js";

export const COLORS = ["green", "blue", "pink", "orange", "purple", "grey"];

export const userView = (user, now) => ({
  id: user.id,
  username: user.username,
  displayName: user.displayName,
  bio: user.bio,
  color: user.color,
  createdAt: user.createdAt,
  online: user.lastSeenAt !== null && now() - user.lastSeenAt < ONLINE_FOR_MS,
});

export const messageView = (message, me) => ({
  id: message.id,
  body: message.body,
  createdAt: message.createdAt,
  mine: message.senderId === me.id,
  read: message.readAt !== null,
});
