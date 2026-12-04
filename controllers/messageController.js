import { ApiError, toId } from "../lib/errors.js";
import { messageView, userView } from "../lib/views.js";

export function makeMessageController({ prisma, now }) {
  async function otherPerson(req) {
    const id = toId(req.params.userId, "That person");
    const user = await prisma.user.findUnique({ where: { id } });
    if (!user) throw new ApiError(404, "That person does not exist");
    return user;
  }
  // Every message between two people, whichever way it went.
  const between = (a, b) => ({ OR: [{ senderId: a, recipientId: b }, { senderId: b, recipientId: a }] });

  // GET /api/conversations
  // One row for each person I have exchanged messages with: who, the last
  // message, and how many of theirs I have not read. Newest first.
  async function listConversations(req, res) {
    const me = req.user.id;
    const rows = await prisma.$queryRaw`
      SELECT partner, MAX(id) AS "lastId",
             COUNT(*) FILTER (WHERE "recipientId" = ${me} AND "readAt" IS NULL) AS unread
      FROM (
        SELECT id, "recipientId", "readAt",
               CASE WHEN "senderId" = ${me} THEN "recipientId" ELSE "senderId" END AS partner
        FROM "Message"
        WHERE "senderId" = ${me} OR "recipientId" = ${me}
      ) AS mine
      GROUP BY partner
      ORDER BY "lastId" DESC`;
    const [users, messages] = await Promise.all([
      prisma.user.findMany({ where: { id: { in: rows.map((row) => row.partner) } } }),
      prisma.message.findMany({ where: { id: { in: rows.map((row) => row.lastId) } } }),
    ]);
    res.json({
      conversations: rows.map((row) => ({
        user: userView(users.find((user) => user.id === row.partner), now),
        last: messageView(messages.find((message) => message.id === row.lastId), req.user),
        unread: Number(row.unread), // COUNT comes back as a BigInt
      })),
    });
  }

  // GET /api/messages/:userId            the last 200 messages with that person
  // GET /api/messages/:userId?after=41   only those newer than message 41
  // Opening a conversation marks the other person's messages as read.
  async function listMessages(req, res) {
    const other = await otherPerson(req);
    const after = /^\d{1,9}$/.test(String(req.query.after ?? "")) ? Number(req.query.after) : null;
    const where = { ...between(req.user.id, other.id), ...(after !== null ? { id: { gt: after } } : {}) };
    const newest = await prisma.message.findMany({ where, orderBy: { id: "desc" }, take: 200 });
    await prisma.message.updateMany({ where: { senderId: other.id, recipientId: req.user.id, readAt: null }, data: { readAt: now() } });
    // Which of my own messages they have read, so the page can update ticks.
    const lastRead = await prisma.message.findFirst({ where: { senderId: req.user.id, recipientId: other.id, readAt: { not: null } }, orderBy: { id: "desc" }, select: { id: true } });
    res.json({ user: userView(other, now), messages: newest.reverse().map((message) => messageView(message, req.user)), lastReadId: lastRead?.id ?? null });
  }

  // POST /api/messages/:userId  { "body": "Howzit" }
  // The sender is always the logged in user. It is never read from the request.
  async function sendMessage(req, res) {
    const other = await otherPerson(req);
    if (other.id === req.user.id) throw new ApiError(400, "You cannot message yourself");
    const body = typeof req.body?.body === "string" ? req.body.body.trim() : "";
    if (body.length < 1 || body.length > 2000) throw new ApiError(400, "Some fields are not right", [{ field: "body", message: "A message is 1 to 2000 characters" }]);
    const message = await prisma.message.create({ data: { body, senderId: req.user.id, recipientId: other.id, createdAt: now() } });
    res.status(201).json({ message: messageView(message, req.user) });
  }

  return { listConversations, listMessages, sendMessage };
}
