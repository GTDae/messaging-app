import { ApiError, toId } from "../lib/errors.js";
import { COLORS, userView } from "../lib/views.js";

export function makeUserController({ prisma, now }) {
  // GET /api/me
  const me = (req, res) => res.json({ user: userView(req.user, now) });

  // PATCH /api/me  Any of { "displayName", "bio", "color" }
  // Only these three fields are read. The username, and anyone else's
  // profile, cannot be changed from here.
  async function updateMe(req, res) {
    const body = req.body ?? {};
    const data = {};
    const details = [];
    if (body.displayName !== undefined) {
      const value = typeof body.displayName === "string" ? body.displayName.trim().replace(/\s+/g, " ") : "";
      if (value.length < 1 || value.length > 40) details.push({ field: "displayName", message: "A display name is 1 to 40 characters" });
      else data.displayName = value;
    }
    if (body.bio !== undefined) {
      const value = typeof body.bio === "string" ? body.bio.trim() : null;
      if (value === null || value.length > 300) details.push({ field: "bio", message: "A bio is at most 300 characters" });
      else data.bio = value;
    }
    if (body.color !== undefined) {
      if (!COLORS.includes(body.color)) details.push({ field: "color", message: `A colour is one of: ${COLORS.join(", ")}` });
      else data.color = body.color;
    }
    if (details.length) throw new ApiError(400, "Some fields are not right", details);
    const user = await prisma.user.update({ where: { id: req.user.id }, data });
    res.json({ user: userView(user, now) });
  }

  // GET /api/users?search=  Everyone else, people online first.
  async function listUsers(req, res) {
    const search = typeof req.query.search === "string" ? req.query.search.trim() : "";
    const users = await prisma.user.findMany({
      where: {
        id: { not: req.user.id },
        ...(search ? { OR: [{ username: { contains: search, mode: "insensitive" } }, { displayName: { contains: search, mode: "insensitive" } }] } : {}),
      },
      orderBy: { displayName: "asc" },
      take: 100,
    });
    const views = users.map((user) => userView(user, now));
    res.json({ users: [...views.filter((user) => user.online), ...views.filter((user) => !user.online)] });
  }

  // GET /api/users/:userId  One person's profile.
  async function getUser(req, res) {
    const user = await prisma.user.findUnique({ where: { id: toId(req.params.userId, "That person") } });
    if (!user) throw new ApiError(404, "That person does not exist");
    res.json({ user: userView(user, now) });
  }

  return { me, updateMe, listUsers, getUser };
}
