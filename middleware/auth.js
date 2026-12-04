import { ApiError } from "../lib/errors.js";

// How long after their last request someone still counts as online.
export const ONLINE_FOR_MS = 2 * 60 * 1000;

export function makeAuth(prisma, tokens, now) {
  // Reads "Authorization: Bearer <token>" and puts the user on the request.
  // 401 means: I do not know who you are.
  return async function required(req, res, next) {
    const header = req.headers.authorization;
    if (!header) throw new ApiError(401, "Log in first");
    const [scheme, token] = header.split(" ");
    if (scheme !== "Bearer" || !token) throw new ApiError(401, "Send the token as: Authorization: Bearer <token>");
    let payload;
    try {
      payload = tokens.verify(token);
    } catch (error) {
      throw new ApiError(401, error.name === "TokenExpiredError" ? "That token has expired. Log in again." : "That token is not valid");
    }
    const user = await prisma.user.findUnique({ where: { id: Number(payload.sub) } });
    if (!user) throw new ApiError(401, "That token is not valid");

    // Every request is a sign of life. To save writes, the time is only
    // stored when the stored one is more than half a minute old.
    const at = now();
    if (!user.lastSeenAt || at - user.lastSeenAt > 30_000) {
      await prisma.user.update({ where: { id: user.id }, data: { lastSeenAt: at } });
      user.lastSeenAt = at;
    }
    req.user = user;
    next();
  };
}
